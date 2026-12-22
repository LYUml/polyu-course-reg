import { finderBusy, searchSnapshot, freshSearch, writeFields } from './lookup'
import { act, capture, checklistStart, status, openPreview } from './site'
import { advanceEntry } from './registration-entry'
import { confirmPlan, verifyLiveResult } from './confirm'

const scope = globalThis as typeof globalThis & { polyUCourseReg10?: string }
if (
  location.origin === 'https://www38.polyu.edu.hk' &&
  location.pathname.startsWith('/eStudent/') &&
  scope.polyUCourseReg10 !== chrome.runtime.id
) {
  scope.polyUCourseReg10 = chrome.runtime.id
  let last = '',
    timer = 0,
    waitingForRedraw = false
  // JSF may redraw a spinner, a previous error, and a result row in separate batches.
  // Compare snapshots only on an explicit search, never on a background timer.
  let previous: ReturnType<typeof searchSnapshot> | undefined
  function report() {
    if (!chrome.runtime.id) {
      observer.disconnect()
      return
    }
    const page = status()
    const signature = JSON.stringify(page)
    if (signature !== last) {
      last = signature
      void chrome.runtime.sendMessage({ kind: 'entry', ...page }).catch(() => {})
    }
    void chrome.runtime.sendMessage({ kind: 'updated', page }).catch(() => {})
  }
  const observer = new MutationObserver(() => {
    // A MutationObserver already batches synchronous DOM edits. Wake a pending
    // step on its first redraw. It still checks the page before every action.
    if (waitingForRedraw) {
      waitingForRedraw = false
      clearTimeout(timer)
      timer = 0
      report()
      return
    }
    // Coalesce unrelated page edits when browsing. Never fetch or refresh here.
    if (!timer)
      timer = window.setTimeout(() => {
        timer = 0
        report()
      }, 4)
  })
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL('index.html')))
      return
    try {
      if (m.kind === 'status10') reply(status())
      if (m.kind === 'advance10') {
        if (finderBusy()) throw new Error('Wait for the current search to finish.')
        if (m.from === 'preview') {
          if (m.mode !== m.confirmMode || (m.mode !== 'mock' && m.mode !== 'live'))
            throw new Error('Check the preview in eStudent.')
          confirmPlan(m.mode, m.term, m.subjects)
        } else if (m.from === 'search') openPreview(m.mode, m.term, m.subjects)
        else advanceEntry(m.from, m.mode, m.term)
        reply({ state: 'wait', message: 'Waiting for eStudent.' })
      }
      if (m.kind === 'verifyLive10') {
        verifyLiveResult(m.term, m.subjects)
        reply({ state: 'done' })
      }
      if (m.kind === 'capture') reply({ data: capture() })
      if (m.kind === 'checklist') reply({ data: checklistStart() })
      if (m.kind === 'planStep10') {
        if (finderBusy())
          throw new Error('Wait for the subject search to finish before preparing your cart.')
        const rendered = document.body.innerText
        if (m.action.step === 'search') previous = searchSnapshot(rendered)
        if (m.action.step === 'open' && previous && status(rendered).entry === 'search') {
          if (!freshSearch(previous, searchSnapshot(rendered))) {
            waitingForRedraw = true
            reply({ state: 'missing', message: 'Waiting for fresh search results.' })
            return
          }
        }
        const result = writeFields(() => act(m.action, rendered))
        waitingForRedraw = result.state === 'wait' || result.state === 'missing'
        if (
          result.state !== 'missing' &&
          (m.action.step !== 'search' || result.group || result.state !== 'wait')
        )
          previous = undefined
        reply(result)
      }
    } catch (e) {
      reply({ state: 'stop', message: (e as Error).message })
    }
  })
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['hidden', 'aria-hidden', 'disabled', 'value'],
  })
  window.addEventListener('pageshow', report)
  report()
}
