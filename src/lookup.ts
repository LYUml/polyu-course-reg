import { pagedCatalog, turnPage, type Turn } from './paging'
import {
  act,
  enrolled,
  searchChange,
  viewChangeGroup,
  changeOptions,
  type Enrolled,
  status,
  viewGroup,
  backToSearch,
  classes,
  type Mode,
  type Catalog,
  type Classes,
} from './site'

export type Command =
  | { op: 'catalog' }
  | ({ op: 'page' } & Turn)
  | { op: 'classes' }
  | { op: 'search'; code: string; change?: boolean }
  | { op: 'resume'; code: string; change?: boolean }
  | { op: 'enrolled' }
  | { op: 'inspect'; code: string; group: string }
  | { op: 'view' | 'back'; code: string; group: string }
type Request = { mode: Mode; term: string } & Command
export type Reply = { data?: Catalog | Classes | Enrolled[] | true; message?: string }
const scope = globalThis as typeof globalThis & { courseFinder10?: string }
let searching = false
let writing = false
// Native input events fire synchronously while a step is still choosing classes.
// The DOM update after the click, not our own keystroke, signals a response.
export function writeFields<T>(action: () => T) {
  writing = true
  try {
    return action()
  } finally {
    writing = false
  }
}
export function finderBusy() {
  return searching
}
const feedback = /<\s*ERROR\s*>|NO RECORDS? FOUND\b/i
type Snapshot = ReturnType<typeof searchSnapshot>
let stale: Snapshot | undefined
// eStudent can leave the first matching row untouched when adding later rows,
// and replace an error with a new node containing exactly the same message.
export function searchSnapshot(rendered = document.body.innerText) {
  const table = document.getElementById('mainForm:basicSearchTable') as HTMLTableElement | null
  const rows = Array.from(table?.rows ?? [])
    .slice(1)
    .map((row) => ({ row, text: row.textContent }))
  const messages = new Map<Node, string>()
  if (feedback.test(rendered)) {
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const text = n.nodeValue ?? ''
      if (feedback.test(text) && n.parentElement?.checkVisibility({ visibilityProperty: true }))
        messages.set(n, text)
    }
  }
  return { rows, messages }
}
export function freshSearch(before: Snapshot, after: Snapshot) {
  if (after.messages.size)
    return [...after.messages].some(([node, text]) => before.messages.get(node) !== text)
  return (
    after.rows.length > 0 &&
    (before.rows.length !== after.rows.length ||
      after.rows.some(({ row, text }, i) => row !== before.rows[i].row || text !== before.rows[i].text))
  )
}
function check(request: Request) {
  const now = status()
  if (
    !request.term ||
    request.mode === 'none' ||
    now.mode !== request.mode ||
    now.term !== request.term ||
    !['search', 'components'].includes(now.entry) ||
    document.visibilityState === 'hidden'
  )
    throw new Error('Check the open eStudent tab and semester.')
}
function readResults(code: string, change = false) {
  const data = pagedCatalog()
  if (data.query !== code) throw new Error('The eStudent search changed. Check the new results.')
  if (searchSnapshot().messages.size && !data.empty)
    throw new Error('Check the message in eStudent. Try the full subject code.')
  if (change) {
    const requested = changeOptions(code)
    data.subjects = requested?.groups.some((g) => !g.full) ? [requested] : []
    delete data.pagination
  }
  return data
}
// One user query, one click. Observe its response only. Never poll eStudent.
async function search(request: Request & { op: 'search' | 'resume' }) {
  const { code, term, mode } = request
  if (!/^[A-Z0-9][A-Z0-9._/-]{1,31}$/.test(code))
    throw new Error('Enter the subject code shown in eStudent.')
  const before = request.op === 'search' ? searchSnapshot() : undefined
  if (before) {
    const result = writeFields(() =>
      request.change
        ? (searchChange(term, mode, code), { state: 'wait', message: 'Searching' })
        : act({
            mode,
            term,
            step: 'search',
            busy: [],
            subject: { id: 'lookup', code, choices: [], waitlist: false },
          }),
    )
    if (result.state !== 'wait') throw new Error(result.message)
    stale = before
  }
  searching = true
  try {
    return await new Promise<Catalog>((resolve, reject) => {
      const finish = () => {
        clearTimeout(deadline)
        clearTimeout(quiet)
        observer.disconnect()
      }
      function read() {
        try {
          check(request)
          if (document.getElementById('mainForm:basicSearchButton')?.matches(':disabled')) return
          const after = searchSnapshot()
          if (before ? !freshSearch(before, after) : !after.rows.length && !after.messages.size) return
          const data = readResults(code, request.change)
          if (!after.messages.size) stale = undefined
          finish()
          resolve(data)
        } catch (e) {
          finish()
          reject(e)
        }
      }
      let quiet = window.setTimeout(read, before ? 45 : 0)
      const observer = new MutationObserver(() => {
        clearTimeout(quiet)
        quiet = window.setTimeout(read, 45)
      })
      const deadline = window.setTimeout(() => {
        finish()
        reject(new Error('No new results confirmed. Check Basic Search in eStudent.'))
      }, 12000)
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['disabled', 'hidden'],
      })
    })
  } finally {
    searching = false
  }
}
async function lookup(request: Request): Promise<Reply> {
  check(request)
  if (searching && request.op !== 'enrolled') throw new Error('Search in progress. Wait for eStudent.')
  if (request.op === 'search' || request.op === 'resume') return { data: await search(request) }
  if (request.op === 'page') {
    searching = true
    try {
      return { data: await turnPage(request) }
    } finally {
      searching = false
    }
  }
  if (request.op === 'enrolled') return { data: enrolled() }
  if (request.op === 'classes') {
    const info = classes()
    const registered = enrolled().find((s) => s.code === info.code)
    return { data: registered ? { ...info, registered } : info }
  }
  if (request.op === 'inspect') {
    if (stale && !freshSearch(stale, searchSnapshot())) throw new Error('Search for this subject again.')
    viewChangeGroup(request.term, request.mode, request.code, request.group)
    return { data: true }
  }
  if (request.op === 'catalog' || request.op === 'view') {
    if (stale && !freshSearch(stale, searchSnapshot()))
      throw new Error('Waiting for fresh results. Use Search in eStudent.')
    if (request.op === 'catalog') return { data: pagedCatalog() }
    viewGroup(request.term, request.mode, request.code, request.group)
  } else if (request.op === 'back') backToSearch(request.term, request.mode, request.code, request.group)
  else throw new Error('Unknown request.')
  return { data: true }
}
if (
  location.origin === 'https://www38.polyu.edu.hk' &&
  location.pathname.startsWith('/eStudent/') &&
  scope.courseFinder10 !== chrome.runtime.id
) {
  scope.courseFinder10 = chrome.runtime.id
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (
      sender.id !== chrome.runtime.id ||
      sender.url !== chrome.runtime.getURL('index.html') ||
      msg.kind !== 'finder10'
    )
      return
    void lookup(msg.request).then(reply, (e) => reply({ message: (e as Error).message }))
    return true
  })
  // Checkbox changes and manual edits need not mutate the HTML.
  const changedField = (e: Event) => {
    if (
      !writing &&
      chrome.runtime.id &&
      e.target instanceof HTMLInputElement &&
      (e.target.id === 'mainForm:basicSearchSubjectCode' ||
        e.target.closest('[id="mainForm:ComponentTable"]'))
    )
      void chrome.runtime.sendMessage({ kind: 'updated' }).catch(() => {})
  }
  document.addEventListener('input', changedField, true)
}
