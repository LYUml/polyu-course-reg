import { detectEntry, type Entry } from './entry'
import { readRegistrationWindow, type RegistrationWindow } from './registration-window'
import { canResume, matches, overlaps, type Slot, type Subject } from './plan'

export type Mode = 'mock' | 'live' | 'none'
export type State = Entry | 'components' | 'offline' | 'mockComplete' | 'liveReceipt'
export type Status = {
  entry: State
  mode: Mode
  term: string
  checklist?: boolean
  period?: RegistrationWindow
}
export type Action = {
  mode: Mode
  intent?: 'cart' | 'select'
  resume?: boolean
  term: string
  subject: Subject
  step: 'search' | 'open' | 'pick' | 'verify' | 'back' | 'returned'
  group?: string
  omit?: string[]
  busy: Slot[]
  selected?: string[]
  waitlistOffered?: boolean
}
export type Result = {
  state: 'wait' | 'done' | 'skip' | 'stop' | 'fallback' | 'missing'
  message: string
  group?: string
  selected?: string[]
  slots?: Slot[]
  waitlistOffered?: boolean
  rank?: number
  matched?: boolean
}
export type Capture = {
  code: string
  group: string
  items: { code: string; checked: boolean; slots: Slot[] }[]
}
export type Enrolled = {
  code: string
  group: string
  components: string[]
  approval: boolean
  title?: string
}
export type Offering = {
  code: string
  title: string
  waitlist: boolean
  groups: { group: string; seats: number; full: boolean }[]
  page?: number
}
export type Catalog = {
  query: string
  subjects: Offering[]
  empty?: boolean
  pagination?: { current: number; last: number; hasNext: boolean }
}
export type Classes = Omit<Capture, 'items'> & {
  registered?: Enrolled
  title: string
  full: boolean
  items: (Capture['items'][number] & { seats: number | null; disabled: boolean })[]
}
export const disconnected: Status = { entry: 'offline', mode: 'none', term: '' }
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase()
const txt = (e: Element | null | undefined) => norm((e as HTMLElement)?.innerText ?? e?.textContent ?? '')
const titleText = (e: HTMLElement | undefined) =>
  (e?.innerText ?? e?.textContent ?? '').trim().replace(/\s+/g, ' ')
const id = <T extends HTMLElement = HTMLElement>(key: string) =>
  document.getElementById('mainForm:' + key) as T | null
function displayed(e: HTMLElement) {
  const css = getComputedStyle(e)
  return css.display !== 'none' && css.visibility !== 'hidden' && css.visibility !== 'collapse'
}
function visible(e: HTMLElement | null) {
  if (!e || e.closest('[hidden],[aria-hidden="true"]')) return false
  if (e.checkVisibility) return e.checkVisibility({ visibilityProperty: true })
  for (let p: HTMLElement | null = e; p; p = p.parentElement) if (!displayed(p)) return false
  return true
}
function must(test: unknown, message: string): asserts test {
  if (!test) throw new Error(message)
}
export function status(rendered = document.body?.innerText): Status {
  let entry: State = detectEntry(document, rendered)
  const path = location.pathname
  // The Mock receipt is a separate page without a term or a subject table.
  // A preview, generic welcome notice or the same text on Live is not a receipt.
  if (
    location.origin === 'https://www38.polyu.edu.hk' &&
    path === '/eStudent/secure/my-subject-registration/mock-subject-register-preview-confirmation.jsf' &&
    entry === 'other' &&
    !id('confirmButton')
  ) {
    const receipt = norm(rendered ?? document.body?.textContent ?? '')
    if (
      receipt.includes('MOCK SUBJECT REGISTRATION COMPLETED!') &&
      receipt.includes('YOU HAVE SUCCESSFULLY COMPLETED THE MOCK SUBJECT REGISTRATION') &&
      receipt.includes('NOT BE RECORDED IN YOUR CUMULATIVE SUBJECT REGISTRATION RECORD') &&
      !receipt.includes('NOT YET COMPLETED')
    )
      return { entry: 'mockComplete', mode: 'mock', term: '' }
  }
  const route =
    /^\/eStudent\/secure\/my-subject-registration\/(mock-)?subject-register-(select-subject|select-acad-year-sem)\.jsf$/.exec(
      path,
    )
  const mode: Mode = !route ? 'none' : route[1] ? 'mock' : 'live'
  if (
    route &&
    !['queue', 'expired', 'closed', 'login', 'preview'].includes(entry) &&
    visible(id('ComponentTable'))
  )
    entry = 'components'
  // The final page can still show "Preview and Confirm" in its step indicator.
  // Require the dedicated Live destination, a reference and a registration message.
  const result =
    location.origin === 'https://www38.polyu.edu.hk' &&
    path === '/eStudent/secure/my-subject-registration/subject-register-preview-confirmation.jsf' &&
    (entry === 'other' || entry === 'preview') &&
    !id('confirmButton')
  const m =
    (route || result) &&
    norm(rendered ?? document.body?.textContent ?? '').match(
      /ACADEMIC YEAR(?:\s*\/\s*SEMESTER)?\s*:\s*(\d{4})[/-](\d\d)\s+(SEMESTER\s+[12]|SUMMER TERM)\b/,
    )
  const term = m
    ? m[1] + '-' + m[2] + ' ' + (m[3].startsWith('SEM') ? 'Semester ' + m[3].at(-1) : 'Summer Term')
    : ''
  if (result && term) {
    const receipt = norm(rendered ?? document.body?.textContent ?? '')
    if (
      /\bREFERENCE (?:NO\.?|NUMBER)\s*:?\s*\d{5,}\b/.test(receipt) &&
      /\bHAVE BEEN REGISTERED SUCCESSFULLY\b/.test(receipt) &&
      /\bREGISTERED SUBJECT(?:\(S\)|S\b)/.test(receipt) &&
      !/NOT YET COMPLETED|<\s*ERROR\s*>|MOCK SUBJECT REGISTRATION COMPLETED/.test(receipt)
    )
      return { mode: 'live', entry: 'liveReceipt', term }
  }
  if (
    path === '/eStudent/secure/my-subject-registration/personal-checklist.jsf' &&
    visible(id('personalChecklistTable')) &&
    entry === 'other'
  ) {
    // Include the period in the page signature so a semester redraw invalidates old dates.
    const page: Status = { mode, entry, term, checklist: true }
    try {
      page.period = readRegistrationWindow()
    } catch {
      // Incomplete or ambiguous dates give no suggested start time.
    }
    return page
  }
  return { mode, entry, term }
}
/** Read only the displayed term and registration start when explicitly requested. */
export function checklistStart(): { term: string; startAt: number } {
  must(status().checklist, 'Open Personal Checklist in this tab first.')
  const terms = Array.from(document.querySelectorAll('select'))
    .filter(visible)
    .map((s) => s.selectedOptions[0]?.text.trim().replace('/', '-').replace(/\s+/g, ' ') || '')
    .filter((s) => /^\d{4}-\d\d (Semester [12]|Summer Term)$/.test(s))
  must(terms.length === 1, 'Check the academic term in Personal Checklist.')
  const rows = Array.from(id<HTMLTableElement>('personalChecklistTable')!.rows).filter(
    (r) => visible(r) && /^SUBJECT REGISTRATION(?:\s*-|$)/.test(txt(r.cells[0])),
  )
  must(rows.length === 1, 'Enter the assigned time manually. No unique registration period found.')
  const m = txt(rows[0].cells[1]).match(/^(\d{1,2})-([A-Z]{3})-(\d{4}) (\d{1,2}):(\d{2}) TO /)
  must(m, 'Unknown date format. Enter the assigned time manually.')
  const month = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ').indexOf(m[2])
  const local = new Date(Date.UTC(+m[3], month, +m[1], +m[4], +m[5]))
  must(
    month >= 0 && local.getUTCDate() === +m[1] && local.getUTCMonth() === month && +m[4] < 24 && +m[5] < 60,
    'Check date and time manually.',
  )
  return { term: terms[0], startAt: local.getTime() - 28800000 }
}
function buttonReady(button: HTMLInputElement | null, label: string): button is HTMLInputElement {
  return (
    !!button &&
    visible(button) &&
    !button.matches(':disabled,[aria-disabled="true"]') &&
    ['button', 'submit'].includes(button.type) &&
    norm(button.value) === norm(label)
  )
}
function clickButton(button: HTMLInputElement | null, label: string) {
  must(buttonReady(button, label), 'Expected “' + label + '”. Check the page and continue manually.')
  button.click()
}
function rows(key: string) {
  const t = id<HTMLTableElement>(key)
  must(
    t && t.rows && txt(t.rows[0]?.cells[1]) === 'SUBJECT CODE',
    'Cannot verify cart and waitlist. Check the page.',
  )
  return [...t.rows].slice(1)
}
function cartRow(code: string) {
  const found = rows('selectedSubjectTable').filter((r) => txt(r.cells[1]) === code)
  must(found.length <= 1, 'Multiple cart rows for this subject. Review them in eStudent.')
  return found[0] as HTMLTableRowElement | undefined
}
function label(raw: string) {
  const m = norm(raw).match(
    /^([A-Z0-9._/-]+)\s*\(\s*(\d+)\s*(?:(?:W\s*=\s*\d+|\(W\s*=\s*\d+\))\s*)?\)(?:\s*\(W\s*=\s*\d+\))?$/,
  )
  if (!m || !/^[A-Z0-9][A-Z0-9._/-]{0,31}$/.test(m[1])) return null
  const seats = Number(m[2])
  if (!Number.isSafeInteger(seats)) return null
  return { group: m[1], seats, full: seats === 0 || /W\s*=/.test(norm(raw)) }
}
function selectedGroup(select: HTMLSelectElement) {
  const result = label(select.selectedOptions[0]?.label ?? '')
  must(result, 'Unknown group format. Review the group in eStudent.')
  return result
}
function groupOptions(select: HTMLSelectElement) {
  // Native options do not have layout boxes while their menu is closed.
  return Array.from(select.options).flatMap((o) => {
    const info = label(o.label)
    if (
      !info ||
      o.matches(':disabled') ||
      o.closest('[disabled],[aria-disabled="true"],[hidden],[aria-hidden="true"]') ||
      !displayed(o) ||
      (o.parentElement?.tagName === 'OPTGROUP' && !displayed(o.parentElement))
    )
      return []
    return [{ ...info, o }]
  })
}
function openGroup(
  select: HTMLSelectElement,
  plus: HTMLInputElement,
  option: HTMLOptionElement,
  group: string,
) {
  // Option values are opaque server identifiers. Match only the displayed label.
  select.selectedIndex = option.index
  must(selectedGroup(select).group === group, 'Group changed unexpectedly.')
  clickButton(plus, '+')
}
function slot(row: HTMLTableRowElement): Slot[] {
  const c = [...row.cells].map(txt)
  const day = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].indexOf(c[4]?.slice(0, 3)) + 1
  const time = (s: string) =>
    /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(s) ? Number(s.split(':')[0]) * 60 + Number(s.slice(-2)) : -1
  const start = time(c[5]),
    end = time(c[6])
  if (!day || start < 0 || end <= start) return []
  const [every, first, last] = c.slice(1, 4).map(Number)
  const weeks: number[] = []
  if ([every, first, last].every((n) => Number.isInteger(n) && n > 0 && n <= 53))
    for (let n = first; n <= last; n += every) weeks.push(n)
  return [{ day, start, end, ...(weeks.length ? { weeks } : {}) }]
}
function componentInfo() {
  const select = id<HTMLSelectElement>('selectCompSubjectGroup')
  const table = id<HTMLTableElement>('ComponentTable')
  const cells = select?.closest('tr')?.cells
  must(
    select &&
      cells &&
      /^SUBJECT CODE\s*:$/.test(txt(cells[0])) &&
      table &&
      txt(table.rows[0]?.cells[0]) === 'COMPONENT CODE',
    'Unrecognized component screen.',
  )
  const code = txt(cells[1])
  const { group, full } = selectedGroup(select)
  const items = [...table.rows].slice(1).map((r) => {
    const box = r.querySelector<HTMLInputElement>(
      'input[type="checkbox"][id^="mainForm:ComponentTable:"][id$=":selectCompSelected_"]',
    )
    must(
      box && visible(box) && /^[A-Z0-9][A-Z0-9._/ -]*$/.test(txt(r.cells[0])),
      'Check multi-row or linked components manually.',
    )
    return { code: txt(r.cells[0]), checked: box.checked, slots: slot(r), box, seats: txt(r.cells[8]) }
  })
  must(
    items.length && new Set(items.map((x) => x.code)).size === items.length,
    'Ambiguous components. Review the rows manually.',
  )
  const title = /^SUBJECT TITLE\s*:$/.test(txt(cells[2])) ? titleText(cells[3]) : ''
  return { code, title, group, full, items }
}
export function capture(): Capture {
  must(status().entry === 'components', 'Open a group with + first.')
  const { code, group, items } = componentInfo()
  return { code, group, items: items.map(({ code, checked, slots }) => ({ code, checked, slots })) }
}
function registration(expected?: { term: string; mode: Mode }, rendered?: string) {
  const now = status(rendered)
  must(document.visibilityState !== 'hidden', 'Keep this eStudent tab active.')
  must(
    now.mode !== 'none' &&
      now.term &&
      (!expected || (now.mode === expected.mode && now.term === expected.term)) &&
      location.pathname.endsWith('-select-subject.jsf'),
    'Page or term changed. Check the active tab.',
  )
  must(['search', 'components'].includes(now.entry), 'Paused. Check your eStudent session.')
  return now
}

// Preserve separators even in a text-only test document without innerText.
function lines(cell: HTMLElement) {
  return norm(cell.innerText ?? [...cell.childNodes].map((n) => n.textContent).join(' '))
}
// A displayed Registered row is evidence of an existing class. Pending cart actions are not.
const identifier = /^[A-Z0-9][A-Z0-9._/-]{0,31}$/
export const registeredType =
  /^REGISTERED(?:\s*[-–—]\s*PRE-ASSIGNED)?(?:\s+\(?(NEED APPROVAL BEFORE DROPPING)\.?\)?)?$/
function registrationRows(selected: HTMLTableRowElement[]): Enrolled[] {
  const seen = new Set<string>()
  const current = new Map<string, Enrolled>()
  for (const row of selected) {
    if (!visible(row)) continue
    const code = txt(row.cells[1])
    if (!identifier.test(code)) continue
    if (seen.has(code)) {
      current.delete(code)
      continue
    }
    seen.add(code)
    const cells = row.cells
    if (cells.length < 6 || ![1, 3, 4, 5].every((i) => visible(cells[i]))) continue
    const type = lines(cells[5]).match(registeredType)
    const group = txt(cells[3])
    if (!type || !identifier.test(group)) continue
    const components = lines(cells[4])
      .split(/[\s,;/+]+/)
      .filter(Boolean)
    if (
      !components.length ||
      components.length > 32 ||
      new Set(components).size !== components.length ||
      components.some((c) => !/^[A-Z][A-Z0-9._-]{0,47}$/.test(c) || !/\d/.test(c))
    )
      continue
    current.set(code, { code, group, components, approval: !!type[1] })
  }
  return [...current.values()]
}

export function enrolled(): Enrolled[] {
  registration()
  return registrationRows(rows('selectedSubjectTable'))
}

function submitSearch(input: HTMLInputElement, code: string) {
  input.value = code
  input.dispatchEvent(new Event('input', { bubbles: true }))
  must(input.value === code, 'Check the search field.')
  clickButton(id('basicSearchButton'), 'Search')
}

/** Inspect a registered subject through Basic Search without modifying its cart row. */
export function searchChange(term: string, mode: Mode, code: string): void {
  must(registration({ term, mode }).entry === 'search', 'Open Basic Search first.')
  const input = id<HTMLInputElement>('basicSearchSubjectCode')
  must(
    input &&
      visible(input) &&
      !input.matches(':disabled') &&
      !input.readOnly &&
      buttonReady(id<HTMLInputElement>('basicSearchButton'), 'Search'),
    'Open Basic Search first.',
  )
  const exact = norm(code)
  must(
    identifier.test(exact) &&
      registrationRows(rows('selectedSubjectTable')).some((s) => s.code === exact) &&
      !rows('waitListSubjectTable').some((r) => txt(r.cells[1]) === exact),
    'Check the current registered subject in eStudent.',
  )
  submitSearch(input, exact)
}

/** Collect only what the open Basic Search table offers. Do not retain DOM nodes across JSF redraws. */
function readCatalog(expected?: { term: string; mode: Mode }, allowRegisteredCode?: string) {
  must(registration(expected).entry === 'search', 'Open Basic Search first.')
  const input = id<HTMLInputElement>('basicSearchSubjectCode')
  must(input && visible(input) && !input.readOnly, 'Open Basic Search first.')
  const query = norm(input.value)
  const data: Catalog = { query, subjects: [] }
  const targets = new Map<
    string,
    { select: HTMLSelectElement; plus: HTMLInputElement; options: ReturnType<typeof groupOptions> }
  >()
  const result = { data, targets }
  if (input.matches(':disabled') || id('basicSearchButton')?.matches(':disabled')) return result
  const feedback = txt(document.body)
  if (/NO RECORDS? FOUND\b/.test(feedback)) {
    data.empty = true
    return result
  }
  if (/<\s*ERROR\s*>/.test(feedback)) return result
  const table = id<HTMLTableElement>('basicSearchTable')
  if (!table?.rows?.length || !visible(table)) return result
  const headers = table.rows[0].cells
  if (txt(headers[0]) !== 'SUBJECT CODE' || txt(headers[1]) !== 'SUBJECT TITLE') return result
  // Registered and in-cart subjects share selectedSubjectTable on eStudent.
  const selected = rows('selectedSubjectTable')
  const exclude = new Set(selected.map((r) => txt(r.cells[1])))
  if (allowRegisteredCode !== undefined) {
    if (!registrationRows(selected).some((s) => s.code === allowRegisteredCode)) return result
    exclude.delete(allowRegisteredCode)
  }
  for (const r of rows('waitListSubjectTable')) exclude.add(txt(r.cells[1]))
  const unique = new Map<string, HTMLTableRowElement | null>()
  for (const row of [...table.rows].slice(1)) {
    const code = txt(row.cells[0])
    if (
      !code.startsWith(query) ||
      (allowRegisteredCode !== undefined && code !== allowRegisteredCode) ||
      !identifier.test(code) ||
      exclude.has(code) ||
      !visible(row) ||
      !visible(row.cells[0])
    )
      continue
    unique.set(code, unique.has(code) ? null : row)
  }
  for (const [code, row] of unique) {
    if (!row) continue
    const selects = row.querySelectorAll<HTMLSelectElement>(
      'select[id^="mainForm:basicSearchTable:"][id$=":basicSearchSubjectGroup_"]',
    )
    const buttons = row.querySelectorAll<HTMLInputElement>(
      'input[id^="mainForm:basicSearchTable:"][id$=":basicSearchAddSubjectButton_"]',
    )
    const select = selects[0],
      plus = buttons[0]
    if (
      selects.length !== 1 ||
      buttons.length !== 1 ||
      !buttonReady(plus, '+') ||
      !visible(select) ||
      select.matches(':disabled,[aria-disabled="true"]') ||
      select.multiple ||
      select.id.replace(/:basicSearchSubjectGroup_$/, ':basicSearchAddSubjectButton_') !== plus.id
    )
      continue
    const all = groupOptions(select)
    const seen = new Set<string>(),
      ambiguous = new Set<string>()
    for (const { group } of all) {
      if (seen.has(group)) ambiguous.add(group)
      seen.add(group)
    }
    const options = all.filter(({ group }) => !ambiguous.has(group))
    if (!options.length) continue
    const groups = options.map(({ group, seats, full }) => ({ group, seats, full }))
    data.subjects.push({
      code,
      title: titleText(row.cells[1]),
      waitlist: txt(row.cells[5]) === 'YES',
      groups,
    })
    targets.set(code, { select, plus, options })
  }
  return result
}

export function catalog(): Catalog {
  return readCatalog().data
}

export function changeOptions(code: string): Offering | undefined {
  return readCatalog(undefined, norm(code)).data.subjects[0]
}

export function classes(): Classes {
  must(registration().entry === 'components', 'Open a group with + first.')
  const { code, title, group, full, items } = componentInfo()
  return {
    code,
    title,
    group,
    full,
    items: items.map(({ code, checked, slots, seats, box }) => ({
      code,
      checked,
      slots,
      seats: /^\d+$/.test(seats) && Number.isSafeInteger(Number(seats)) ? Number(seats) : null,
      disabled: box.matches(':disabled,[aria-disabled="true"]'),
    })),
  }
}

function inspectGroup(source: ReturnType<typeof readCatalog>, code: string, group: string): void {
  const target = source.targets.get(norm(code))
  const option = target?.options.find((x) => x.group === norm(group))
  must(target && option, 'Group unavailable. Check the current search results.')
  must(!option.full, 'This group is full. Check waitlisting in eStudent manually.')
  openGroup(target.select, target.plus, option.o, option.group)
}

export function viewGroup(term: string, mode: Mode, code: string, group: string): void {
  inspectGroup(readCatalog({ term, mode }), code, group)
}

export function viewChangeGroup(term: string, mode: Mode, code: string, group: string): void {
  inspectGroup(readCatalog({ term, mode }, norm(code)), code, group)
}

export function backToSearch(term: string, mode: Mode, code: string, group: string): void {
  must(registration({ term, mode }).entry === 'components', 'Check the active component page.')
  const current = componentInfo()
  must(
    current.code === norm(code) && current.group === norm(group),
    'Subject or group changed. Check eStudent.',
  )
  must(
    !current.items.some((x) => x.checked) &&
      !id('ComponentTable')?.querySelector('input[type="checkbox"]:checked'),
    'Components are checked. Review your selections and use Back in eStudent manually.',
  )
  clickButton(id<HTMLInputElement>('backButton'), 'Back')
}

const skip = (message: string): Result => ({ state: 'skip', message })
const wait = (message: string, group?: string): Result => ({ state: 'wait', message, group })
function cartChoice(row?: HTMLTableRowElement) {
  if (!row || !visible(row) || ![1, 3, 4, 5].every((i) => row.cells[i] && visible(row.cells[i]))) return
  const type = lines(row.cells[5])
  if (
    /\b(?:DROP|DROPPED|DELETE|REMOVE|CANCEL|WAITLISTED|REJECTED|NOT REGISTERED|UNSUCCESSFUL|ERROR)\b/.test(
      type,
    ) ||
    type === 'FAILED'
  )
    return
  const group = txt(row.cells[3])
  const components = lines(row.cells[4])
    .split(/\s*[,;+]\s*|\s+\/\s+|\s+(?=[A-Z]+\d)/)
    .filter(Boolean)
  if (group && components.length) return { group, components }
}
function verifyOrigin(subject: Subject, row?: HTMLTableRowElement) {
  if (!subject.from) {
    must(!row, 'This subject is now in the cart. Check the row in eStudent.')
    return
  }
  const current = row && registrationRows([row])[0]
  must(
    current &&
      matches(subject.from, current.group, current.components) &&
      subject.from.approval === current.approval,
    'Your registered class or approval status changed. Check From before running this step.',
  )
}
const onWaitlist = (code: string) => rows('waitListSubjectTable').some((r) => txt(r.cells[1]) === code)

/** Only open the reversible preview when every planned selection still matches.
 * eStudent reuses confirmButton on the next page, so its action label matters. */
export function openPreview(mode: Mode, term: string, subjects: Subject[]) {
  must(registration({ mode, term }).entry === 'search' && subjects.length, 'Check your cart in eStudent.')
  must(!/<\s*ERROR\s*>/.test(txt(document.body)), 'Review the message from eStudent.')
  const table = rows('selectedSubjectTable')
  const registered = new Set(registrationRows(table).map((row) => row.code))
  const planned = new Set(subjects.map((s) => norm(s.code)))
  for (const row of table) {
    const code = txt(row.cells[1])
    must(
      planned.has(code) || registered.has(code),
      'The cart includes other changes. Review it in eStudent.',
    )
  }
  for (const s of subjects) {
    const actual = cartChoice(cartRow(norm(s.code)))
    must(
      actual &&
        !onWaitlist(norm(s.code)) &&
        s.choices.some(
          (c) => c.group !== '*' && c.components.length && matches(c, actual.group, actual.components),
        ),
      'Check the final cart row for ' + s.code + ' in eStudent.',
    )
  }
  must(
    document.querySelectorAll('[id="mainForm:confirmButton"]').length === 1,
    'Check the Preview button in eStudent.',
  )
  clickButton(id('confirmButton'), 'Proceed to Preview')
}

export function act(a: Action, rendered = document.body.innerText): Result {
  const now = registration(a, rendered)
  const pageText = norm(rendered ?? document.body.textContent ?? '')
  const code = norm(a.subject.code)
  const existing = cartRow(code)
  const change = !!a.subject.from
  const cart = now.mode === 'mock' ? 'Mock cart' : 'Official cart'
  const error = /<\s*ERROR\s*>/.test(pageText)
  if (
    ((a.step === 'search' && a.group) || a.step === 'returned' || a.step === 'verify') &&
    (now.entry === 'components' || id('basicSearchButton')?.matches(':disabled')) &&
    !error
  )
    return { state: 'missing', message: 'Waiting for Basic Search to return.' }
  if (a.step !== 'search') must(!error, 'eStudent returned an error. Review the page before restarting.')
  if (a.step === 'verify') {
    if (!existing) return { state: 'missing', message: 'Waiting for the cart row.' }
    const actual = cartChoice(existing)
    must(
      actual &&
        a.group &&
        a.selected?.length &&
        matches({ group: a.group, components: a.selected }, actual.group, actual.components) &&
        !onWaitlist(code),
      'Cart row changed. Review group and components manually.',
    )
    return {
      state: 'done',
      message:
        (change ? 'Change' : 'Add') +
        ' verified in ' +
        cart +
        ' · ' +
        a.group +
        ' / ' +
        actual.components.join(', '),
    }
  }
  if (a.step === 'returned') return skip('None of the saved classes is available.')
  if (onWaitlist(code)) {
    must(!change, 'Cannot switch a waitlisted subject. Review eStudent.')
    return skip('Already waitlisted. No changes made.')
  }
  if (existing && a.step === 'search') {
    const actual = cartChoice(existing)
    const matched =
      actual &&
      a.subject.choices.find(
        (c) => c.components.length && c.group !== '*' && matches(c, actual.group, actual.components),
      )
    if (matched)
      return { ...skip('Already matches the cart or registration.'), matched: true, slots: matched.slots }
    if (!change) return skip('Already in cart or registered. Review the existing row.')
  }
  verifyOrigin(a.subject, existing)
  if (a.resume && a.step === 'pick') {
    const registered = existing && registrationRows([existing])[0]
    must(
      canResume(a.subject, { ...classes(), registered }),
      'The open class changed. Review your selection first.',
    )
  }
  if (a.step === 'open' && /NO RECORDS? FOUND\b/.test(pageText))
    return skip('eStudent returned no records.')
  if (a.step === 'search' || a.step === 'open') {
    must(now.entry === 'search', 'Return to Basic Search first.')
    const input = id<HTMLInputElement>('basicSearchSubjectCode')
    must(
      input && visible(input) && !input.matches(':disabled,[aria-disabled="true"]') && !input.readOnly,
      'Open Basic Search first.',
    )
    const table = id<HTMLTableElement>('basicSearchTable')
    if (a.step === 'search') {
      // Reuse a completed, visible result only for a deliberate run of a saved plan.
      // Finder searches still issue exactly one Search. No cross-page cache is trusted.
      const query = norm(input.value)
      const reuse =
        a.intent === 'cart' &&
        query &&
        code.startsWith(query) &&
        !error &&
        !/NO RECORDS? FOUND\b/.test(pageText) &&
        buttonReady(id('basicSearchButton'), 'Search') &&
        table &&
        visible(table) &&
        [...table.rows].slice(1).some((r) => txt(r.cells[0]) === code)
      if (!reuse) {
        submitSearch(input, code)
        return wait('Searching')
      }
    }
    if (
      !table ||
      table.rows.length < 2 ||
      (a.step === 'open' && norm(input.value) !== code) ||
      id('basicSearchButton')?.matches(':disabled')
    )
      return { state: 'missing', message: 'No search result yet.' }
    must(
      visible(table) && txt(table.rows[0].cells[0]) === 'SUBJECT CODE',
      'Check the Basic Search results.',
    )
    const found = [...table.rows].slice(1).filter((r) => txt(r.cells[0]) === code)
    if (!found.length) return skip('No exact code in these results.')
    must(found.length === 1, 'Multiple matching rows. Select manually.')
    const row = found[0]
    const selects = row.querySelectorAll<HTMLSelectElement>(
      'select[id^="mainForm:basicSearchTable:"][id$=":basicSearchSubjectGroup_"]',
    )
    const buttons = row.querySelectorAll<HTMLInputElement>(
      'input[id^="mainForm:basicSearchTable:"][id$=":basicSearchAddSubjectButton_"]',
    )
    const select = selects[0],
      plus = buttons[0]
    if (
      !visible(row) ||
      !visible(row.cells[0]) ||
      !select ||
      !plus ||
      !visible(select) ||
      select.matches(':disabled,[aria-disabled="true"]') ||
      !visible(plus) ||
      plus.matches(':disabled,[aria-disabled="true"]')
    )
      return skip('No selectable group.')
    must(
      selects.length === 1 &&
        buttons.length === 1 &&
        !select.multiple &&
        select.id.replace(/:basicSearchSubjectGroup_$/, ':basicSearchAddSubjectButton_') === plus.id &&
        buttonReady(plus, '+'),
      'Unexpected group controls. Review the result in eStudent.',
    )
    const waitlistOffered = !change && txt(row.cells[5]) === 'YES'
    const offered = groupOptions(select)
    const available = offered.filter((info) => !info.full || (a.subject.waitlist && waitlistOffered))
    for (const [rank, choice] of a.subject.choices.entries()) {
      const options = available.filter(
        (x) =>
          (choice.group === '*' || x.group === norm(choice.group)) &&
          !a.omit?.includes(x.group) &&
          !a.omit?.includes(rank + '|' + x.group),
      )
      if (!options.length) continue
      const opt = options.find((x) => !x.full) ?? options[0]
      must(offered.filter((x) => x.group === opt.group).length === 1, 'Ambiguous group.')
      openGroup(select, plus, opt.o, opt.group)
      return {
        ...wait('Opening group ' + opt.group, opt.group),
        rank,
        waitlistOffered,
      }
    }
    return skip('No eligible ranked group. Check group codes and waitlist preference.')
  }
  if (now.entry !== 'components') return { state: 'missing', message: 'Waiting for the component screen.' }
  const { items, group, full, code: actual } = componentInfo()
  must(code === actual && group === a.group, 'Unexpected subject or group. Check the screen.')
  if (a.step === 'back') {
    must(!items.some((x) => x.box.checked), 'Keep existing selections. Review manually.')
    clickButton(id('backButton'), 'Back')
    return wait('Returning to Basic Search')
  }
  must(a.step === 'pick', 'Unexpected plan step.')
  let reason = 'Requested components unavailable'
  for (const choice of a.subject.choices) {
    if (choice.group !== '*' && norm(choice.group) !== group) continue
    let codes = choice.components.map(norm)
    if (!codes.length) {
      // Only one row per type is an unambiguous default. Never pick an arbitrary tutorial.
      const types = items.map((x) => x.code.match(/^[A-Z]+/)?.[0])
      if (types.includes(undefined) || new Set(types).size !== items.length) {
        reason = 'Specify exact components'
        continue
      }
      codes = items.map((x) => x.code)
    }
    const targets = items.filter((x) => codes.includes(x.code))
    if (
      !matches(
        choice,
        group,
        targets.map((x) => x.code),
      ) ||
      !targets.length ||
      targets.some((x) => x.box.matches(':disabled,[aria-disabled="true"]') && !x.checked)
    )
      continue
    const typeOf = (v: string) => v.match(/^[A-Z]+/)?.[0]
    const required = new Set(items.map((x) => typeOf(x.code)))
    if (
      required.has(undefined) ||
      required.size !== targets.length ||
      new Set(codes.map(typeOf)).size !== required.size
    ) {
      reason = 'Choose one component per type'
      continue
    }
    const acceptWaitlist = !change && a.subject.waitlist && a.waitlistOffered
    if (!acceptWaitlist && (full || targets.some((x) => !/^[1-9]\d*$/.test(x.seats)))) {
      reason = 'Full or uncertain availability'
      continue
    }
    const times = targets.every((t) => t.slots.length)
      ? targets.flatMap((t) => t.slots)
      : (choice.slots ?? [])
    if (overlaps(a.busy, times) || times.some((t, i) => overlaps([t], times.slice(i + 1)))) {
      reason = 'Time clash'
      continue
    }
    must(
      !items.some((x) => x.checked && !codes.includes(x.code)),
      'Existing selections differ. Review manually.',
    )
    for (const t of targets) if (!t.box.checked) t.box.click()
    const checked = componentInfo()
    const after = status()
    must(
      after.mode === now.mode &&
        after.term === now.term &&
        after.entry === 'components' &&
        (acceptWaitlist ||
          (!checked.full && checked.items.every((x) => !x.checked || /^[1-9]\d*$/.test(x.seats)))),
      'Page or seats changed. Review manually.',
    )
    must(
      checked.group === group &&
        checked.code === code &&
        matches(
          { group, components: codes },
          group,
          checked.items.filter((x) => x.checked).map((x) => x.code),
        ),
      'Selection changed. Review components manually.',
    )
    const selection = group + ' / ' + codes.join(', ')
    if (now.mode === 'live' && a.intent !== 'cart')
      return {
        state: 'done',
        message: 'Selected ' + selection + '. Review seats and waitlist, then add manually.',
        slots: times,
      }
    verifyOrigin(a.subject, cartRow(code))
    must(!onWaitlist(code), 'Waitlist changed. Review eStudent.')
    clickButton(id('selectButton'), 'Add to Cart')
    return {
      state: 'wait',
      message: (change ? 'Switch' : 'Add') + ' · ' + selection,
      selected: codes,
      slots: times,
    }
  }
  return { state: 'fallback', message: reason + ' for ' + group + '.' }
}
