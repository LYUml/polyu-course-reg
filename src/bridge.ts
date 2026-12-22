import type { Command, Reply } from './lookup'
import {
  disconnected,
  type Status,
  type Result,
  type Action,
  type Catalog,
  type Classes,
  type Enrolled,
} from './site'
import { conflicts, validate, hasExactTargets, matches, type Subject, type Plan, type Slot } from './plan'

const host = 'https://www38.polyu.edu.hk/eStudent/'
const send = <T>(id: number, message: object): Promise<T> =>
  chrome.tabs.sendMessage(id, message, { frameId: 0 })
async function readPage(id: number, complete: boolean) {
  let page = await send<Status>(id, { kind: 'status10' }).catch(() => undefined)
  if (!page && complete) {
    // A JSF postback may have loaded a previous generation of the unpacked script.
    // Probe and reattach before sending any command. Only the read may be repeated.
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] })
    page = await send<Status>(id, { kind: 'status10' })
  }
  return page
}
export async function current() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
  const id = tab?.id
  if (!id || !tab.url?.startsWith(host)) return { id: 0, page: disconnected }
  try {
    const page = await readPage(id, tab.status === 'complete')
    if (page) return { id, page }
  } catch {
    /* a normal navigation can destroy the previous document */
  }
  return { id, page: disconnected }
}
export type Session = { id: number; mode: Status['mode']; term: string }
type ResponseData = {
  resume: Catalog
  enrolled: Enrolled[]
  inspect: true
  page: Catalog
  catalog: Catalog
  classes: Classes
  search: Catalog
  view: true
  back: true
}
export async function lookup<C extends Command>(
  { id, mode, term }: Session,
  request: C,
): Promise<ResponseData[C['op']]> {
  const active = await current()
  if (
    !id ||
    id !== active.id ||
    !term ||
    active.page.term !== term ||
    active.page.mode !== mode ||
    mode === 'none'
  )
    throw new Error('Check the active tab and term.')
  const message = { kind: 'finder10', request: { ...request, mode, term } }
  // Basic Search can replace the entire JSF document. Its message channel
  // then closes before the new table is rendered. Reattach for a read only.
  if (request.op === 'search') {
    let timer = 0
    let completed: () => void
    const navigation = new Promise<void>((resolve) => {
      completed = resolve
    })
    const loaded = (tabId: number, info: { status?: string }) => {
      if (tabId === id && info.status === 'complete') completed()
    }
    chrome.tabs.onUpdated.addListener(loaded)
    try {
      const reply = await send<Reply>(id, message).catch(() => undefined)
      if (reply?.data) return reply.data as ResponseData[C['op']]
      if (reply?.message) throw new Error(reply.message)
      const wait = new Promise<void>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error('Check the search results in eStudent.')), 10000)
      })
      await Promise.race([navigation, wait])
      const data = await lookup(
        { id, mode, term },
        { op: 'resume', code: request.code, change: request.change },
      )
      return data as ResponseData[C['op']]
    } finally {
      clearTimeout(timer)
      chrome.tabs.onUpdated.removeListener(loaded)
    }
  }
  let result = await send<Reply>(id, message).catch(() => undefined)
  // An unpacked extension can still have its older content script on an open tab.
  // Upgrade read access in place. Never repeat an action after a lost response.
  if (
    !result &&
    (request.op === 'catalog' ||
      request.op === 'classes' ||
      request.op === 'enrolled' ||
      request.op === 'resume')
  ) {
    await chrome.scripting.executeScript({ target: { tabId: id }, files: ['content.js'] })
    result = await send<Reply>(id, message)
  }
  if (!result?.data) throw new Error(result?.message || 'Check the eStudent page before continuing.')
  return result.data as ResponseData[C['op']]
}
export type Line = {
  code: string
  text: string
  type:
    | 'active'
    | 'done'
    | 'matched'
    | 'skip'
    | 'stop'
    | 'preview'
    | 'mockComplete'
    | 'mockConfirm'
    | 'liveConfirm'
    | 'liveReceipt'
    | 'reviewReceipt'
  ms: number
}
export async function run(
  id: number,
  page: Status,
  plan: Plan,
  signal: AbortSignal,
  log: (line: Line) => void,
  intent: 'cart' | 'select' = 'select',
  startMode?: 'mock' | 'live',
  confirmMode?: 'mock' | 'live',
  scheduled = false,
) {
  // Both menus lead to the same semester picker. Checklist dates only suggest a start time.
  const stage = (p: Status) => (p.checklist ? 'home' : p.entry)
  const initial = stage(page)
  const waitingAtStart = scheduled && initial === 'queue'
  const mode = initial === 'home' || waitingAtStart ? startMode : page.mode
  if (
    scheduled &&
    (startMode !== mode ||
      (page.mode !== 'none' && page.mode !== startMode) ||
      intent !== 'cart' ||
      initial === 'components')
  )
    throw new Error('Check the scheduled mode and eStudent registration page.')
  if (
    validate(plan).length ||
    !plan.subjects.length ||
    (intent === 'cart' && conflicts(plan.subjects).length) ||
    !plan.term ||
    !mode ||
    mode === 'none' ||
    (['search', 'components'].includes(page.entry) && plan.term !== page.term) ||
    (page.entry === 'components' && !plan.subjects[0].from) ||
    (!waitingAtStart && !['home', 'semester', 'search', 'components'].includes(initial))
  )
    throw new Error('Check the saved term and open eStudent Home or Subject Registration.')
  if (
    confirmMode &&
    (mode !== confirmMode ||
      intent !== 'cart' ||
      plan.finish !== 'preview' ||
      !hasExactTargets(plan.subjects))
  )
    throw new Error('Check the registration mode and exact class choices before confirming.')
  if (
    intent === 'select' &&
    (page.entry !== 'search' || page.mode !== 'live' || plan.subjects.length !== 1 || plan.subjects[0].from)
  )
    throw new Error('Choose one addition to fill in without changing the cart.')
  const start = performance.now()
  let code = plan.name,
    rev = 0,
    release: (() => void) | undefined
  let probe = true,
    documentId: string | undefined
  const wake = () => {
    rev++
    release?.()
  }
  const navigation = (tabId: number, info: { status?: string }) => {
    if (tabId !== id || !info.status) return
    probe = true
    if (info.status === 'complete') wake()
  }
  const onMessage = (m: { kind: string }, s: chrome.runtime.MessageSender) => {
    if (s.tab?.id === id && s.frameId === 0 && m.kind === 'updated') {
      if (!s.documentId || s.documentId !== documentId) probe = true
      documentId = s.documentId
      wake()
    }
  }
  const check = () => {
    if (signal.aborted) throw new Error('Stopped. Check the page before continuing.')
  }
  const report = (text: string, type: Line['type'] = 'active') =>
    log({ code, text, type, ms: Math.round(performance.now() - start) })
  let mark = 0,
    deadline = start + 20000
  async function update(inQueue = false) {
    check()
    const ms = deadline - performance.now()
    if (!inQueue && ms <= 0) throw new Error('No confirmed response. Inspect eStudent before retrying.')
    if (rev === mark)
      await new Promise<void>((resolve, reject) => {
        const timer = inQueue
          ? undefined
          : setTimeout(() => {
              clean()
              reject(new Error('Response timed out. Inspect eStudent before retrying.'))
            }, ms)
        const clean = () => {
          clearTimeout(timer)
          signal.removeEventListener('abort', wake)
          release = undefined
        }
        const wake = () => {
          clean()
          resolve()
        }
        release = wake
        signal.addEventListener('abort', wake, { once: true })
      })
    check()
    mark = rev
  }
  async function ready(read = false, entering = false) {
    let queued = false
    for (;;) {
      check()
      mark = rev
      const tab = await chrome.tabs.get(id)
      check()
      if (!tab.active || !tab.url?.startsWith(host)) throw new Error('Active tab changed. Check eStudent.')
      if (tab.status === 'loading') {
        await update(queued)
        continue
      }
      if (!read && !probe) return
      probe = false
      const current = await readPage(id, tab.status === 'complete')
      check()
      if (probe) {
        await update(queued)
        continue
      }
      if (!current)
        throw new Error('Cannot connect to the new page. Check the cart and reload the extension.')
      // Only a scheduled entry can wait through the site's own queue. Listen for
      // the next page change without refreshing or repeating the previous click.
      if (
        scheduled &&
        entering &&
        current.entry === 'queue' &&
        (current.mode === 'none' || current.mode === mode)
      ) {
        if (!queued) report('In the eStudent queue. Stay in this tab. The plan will continue on admission.')
        queued = true
        await update(true)
        continue
      }
      if (['login', 'expired', 'queue', 'closed'].includes(current.entry))
        throw new Error('Paused. Check your eStudent session and any queue message.')
      if (queued) {
        deadline = performance.now() + 20000
        report('Queue screen changed. Checking the registration page.')
      }
      if (!read && (current.mode !== mode || current.term !== plan.term))
        throw new Error('Page or term changed. Check the active tab.')
      return current
    }
  }
  // Drive only the next expected screen, never replay a click when a reply is lost.
  const verified: Subject[] = []
  async function transition(
    from: 'home' | 'semester' | 'search' | 'preview',
    to: 'semester' | 'search' | 'preview' | 'mockComplete' | 'liveReceipt',
  ) {
    const entering = from === 'home' || from === 'semester'
    const before = await ready(true, entering)
    if (!before || stage(before) !== from || (from !== 'home' && before.mode !== mode))
      throw new Error('Registration page changed. Check eStudent.')
    const submitting = from === 'preview'
    if (
      submitting &&
      (confirmMode !== mode || before.term !== plan.term || verified.length !== plan.subjects.length)
    )
      throw new Error('Not all changes were prepared in this run. Review the preview in eStudent.')
    report(
      submitting
        ? mode === 'mock'
          ? 'Checking changes and confirming Mock'
          : 'Checking changes and confirming Official registration'
        : from === 'home'
          ? mode === 'mock'
            ? 'Opening Mock registration'
            : 'Opening Official registration'
          : from === 'semester'
            ? 'Selecting ' + plan.term
            : confirmMode
              ? 'Opening Preview for automatic confirmation'
              : 'Opening Preview for review',
      submitting ? (mode === 'mock' ? 'mockConfirm' : 'liveConfirm') : 'active',
    )
    mark = rev
    deadline = performance.now() + 20000
    const result = await send<Result>(id, {
      kind: 'advance10',
      from,
      mode,
      term: plan.term,
      subjects: submitting ? verified : from === 'search' ? plan.subjects : undefined,
      confirmMode: submitting ? confirmMode : undefined,
    })
    if (result?.state === 'stop') throw new Error(result.message)
    for (;;) {
      await update()
      const next = await ready(true, entering)
      if (next && stage(next) === from) continue
      if (
        !next ||
        next.mode !== mode ||
        next.entry !== to ||
        (['search', 'preview', 'liveReceipt'].includes(to) && next.term !== plan.term)
      )
        throw new Error('Unexpected registration screen. Review the active tab and term.')
      return
    }
  }
  chrome.runtime.onMessage.addListener(onMessage)
  chrome.tabs.onUpdated.addListener(navigation)
  try {
    let entry = initial
    if (waitingAtStart) {
      const admitted = await ready(true, true)
      if (
        !admitted ||
        (stage(admitted) !== 'home' &&
          !(
            admitted.mode === mode &&
            (admitted.entry === 'semester' || (admitted.entry === 'search' && admitted.term === plan.term))
          ))
      )
        throw new Error('Check the page and semester after leaving the queue.')
      entry = stage(admitted)
    }
    if (entry === 'home') await transition('home', 'semester')
    if (entry === 'home' || entry === 'semester') await transition('semester', 'search')
    let prepared = 0,
      skipped = 0
    const busy: Slot[] = []
    for (const [index, subject] of plan.subjects.entries()) {
      code = subject.code
      const a: Action = {
        mode,
        term: plan.term,
        step: 'search',
        subject,
        intent,
        busy,
        omit: [],
      }
      let awaiting = false
      let exhausted = false
      let first = 0,
        last = 0
      if (index === 0 && page.entry === 'components') {
        a.resume = true
        a.step = 'pick'
        a.group = subject.choices[0].group.toUpperCase()
        a.subject = { ...subject, choices: [subject.choices[0]] }
        last = 1
        report('Checking the open group against the saved change')
      }
      for (;;) {
        if (awaiting) await update()
        check()
        await ready()
        check()
        const r = await send<Result>(id, { kind: 'planStep10', action: a })
        if (!r)
          throw new Error('No reply during ' + a.step + '. Check the page and cart. No click was repeated.')
        if (r.state === 'stop' || (a.resume && r.state !== 'wait')) throw new Error(r.message)
        a.resume = false
        if (r.state === 'missing') {
          awaiting = true
          continue
        }
        if (r.state === 'done' || r.state === 'skip') {
          if (r.state === 'skip' && !r.matched && (subject.from || plan.onUnavailable === 'pause'))
            throw new Error(r.message)
          report(r.message, r.matched ? 'matched' : r.state)
          if (r.state === 'done') {
            prepared++
            if (confirmMode && a.step === 'verify' && a.group && a.selected?.length) {
              const choice = subject.choices.find((c) => matches(c, a.group!, a.selected!))
              if (choice) verified.push({ ...subject, choices: [choice] })
            }
          } else if (!r.matched) skipped++
          if (r.state === 'done' || r.matched) busy.push(...(r.slots || []))
          break
        }
        if (r.state === 'fallback') {
          report(r.message)
          a.subject = subject
          for (let i = first; i < last; i++) a.omit!.push(i + '|' + a.group!)
          const next = last < subject.choices.length || subject.choices[first].group === '*'
          if (a.omit!.length > 32) throw new Error(r.message + ' Review manually.')
          exhausted = !next
          a.step = 'back'
          awaiting = false
          continue
        }
        report(r.message)
        deadline = performance.now() + 20000
        awaiting = true
        if (a.step === 'search' && !r.group) a.step = 'open'
        else if (a.step === 'open' || (a.step === 'search' && r.group)) {
          a.step = 'pick'
          a.group = r.group
          a.waitlistOffered = r.waitlistOffered
          // Only adjacent preferences for this group may be tried before the next group.
          first = r.rank ?? 0
          last = first + 1
          if (subject.choices[first].group !== '*')
            while (subject.choices[last]?.group.toUpperCase() === a.group && last < subject.choices.length)
              last++
          a.subject = { ...subject, choices: subject.choices.slice(first, last) }
        } else if (a.step === 'back') a.step = exhausted ? 'returned' : 'search'
        else if (a.step === 'pick') {
          a.step = 'verify'
          a.selected = r.selected
          busy.push(...(r.slots || []))
        } else throw new Error('Unknown page transition.')
      }
    }
    if (intent === 'cart' && plan.finish === 'preview' && prepared && !skipped) {
      code = plan.name
      await transition('search', 'preview')
      if (confirmMode === 'mock') {
        await transition('preview', 'mockComplete')
        report('eStudent confirmed completion of the Mock exercise.', 'mockComplete')
      } else if (confirmMode === 'live') {
        await transition('preview', 'liveReceipt')
        check()
        const result = await send<Result>(id, { kind: 'verifyLive10', term: plan.term, subjects: verified })
        if (result?.state === 'done') {
          report('All selected groups and components match Registered Subject(s).', 'liveReceipt')
        } else {
          report(
            result?.message || 'Review the registered subjects and waitlist in eStudent.',
            'reviewReceipt',
          )
        }
      } else report('Preview ready. Check your changes and confirm in eStudent.', 'preview')
    }
  } catch (e) {
    const msg = (e as Error).message
    report(
      /receiving end|channel|port closed|tab with id/i.test(msg)
        ? 'Page changed. Verify the current step before restarting.'
        : msg,
      'stop',
    )
  } finally {
    chrome.runtime.onMessage.removeListener(onMessage)
    chrome.tabs.onUpdated.removeListener(navigation)
  }
}
