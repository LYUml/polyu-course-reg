import { detectEntry } from './entry'

/** Hong Kong wall-clock minutes converted to UTC milliseconds. endAt is exclusive. */
export type RegistrationWindow = { term: string; startAt: number; endAt: number }

/** A local, one-shot deadline. Recheck the wall clock after timer drift or sleep. */
export function atOpening(startAt: number, fire: () => void) {
  let timer = 0
  const tick = () => {
    const remaining = startAt - Date.now()
    if (remaining > 0) timer = window.setTimeout(tick, Math.min(remaining, 60_000))
    else fire()
  }
  tick()
  return () => clearTimeout(timer)
}

const minute = 60_000
const hkt = 8 * 60 * minute
const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ')
const academicTerm = /^([1-9]\d{3})-(\d{2}) (?:Semester [12]|Summer Term)$/

export function windowPhase(
  w: RegistrationWindow | undefined,
  term: string,
  now = Date.now(),
): 'unknown' | 'early' | 'open' | 'ended' {
  const match = typeof term === 'string' && academicTerm.exec(term)
  if (!match || !w || w.term !== term || !Number.isFinite(now)) return 'unknown'
  const year = Number(match[1])
  const { startAt, endAt } = w
  if (
    (year + 1) % 100 !== Number(match[2]) ||
    !Number.isSafeInteger(startAt) ||
    !Number.isSafeInteger(endAt) ||
    startAt % minute ||
    endAt % minute ||
    startAt >= endAt ||
    startAt < Date.UTC(year, 0, 1) - hkt ||
    endAt > Date.UTC(year + 2, 0, 1) - hkt
  )
    return 'unknown'
  return now < startAt ? 'early' : now < endAt ? 'open' : 'ended'
}

function readTime(value: string) {
  const m = /^(\d{1,2})-([A-Z]{3})-([1-9]\d{3}) (\d{1,2}):(\d{2})$/i.exec(value)
  if (!m) return NaN
  const month = months.indexOf(m[2].toUpperCase())
  if (month < 0 || +m[4] > 23 || +m[5] > 59) return NaN
  const local = Date.UTC(+m[3], month, +m[1], +m[4], +m[5])
  // Date.UTC normalizes impossible dates such as 31 April.
  return new Date(local).getUTCDate() === +m[1] ? local - hkt : NaN
}

function visible(el: HTMLElement) {
  if (el.closest('[hidden],[aria-hidden="true"]')) return false
  if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    const css = getComputedStyle(p)
    if (css.display === 'none' || /hidden|collapse/.test(css.visibility) || css.opacity === '0')
      return false
  }
  return true
}
const clean = (s: string) => s.trim().replace(/\s+/g, ' ')
const optionTerm = (o: HTMLOptionElement) => clean(o.label).replace('/', '-')

function cell(el?: HTMLTableCellElement) {
  if (!el || !visible(el)) return ''
  if (el.innerText != null) return clean(el.innerText)
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const parts: string[] = []
  for (let n = nodes.nextNode(); n; n = nodes.nextNode())
    if (n.parentElement && visible(n.parentElement)) parts.push(n.nodeValue ?? '')
  return clean(parts.join(' '))
}

/** Read only the selected term and its unique Subject Registration row. */
export function readRegistrationWindow(): RegistrationWindow {
  if (
    location.origin !== 'https://www38.polyu.edu.hk' ||
    location.pathname !== '/eStudent/secure/my-subject-registration/personal-checklist.jsf' ||
    document.visibilityState !== 'visible' ||
    detectEntry(document) !== 'other'
  )
    throw new Error('Open Personal Checklist in the active eStudent tab first.')
  const selectors = [...document.querySelectorAll('select')].filter(
    (s) => visible(s) && [...s.options].some((o) => academicTerm.test(optionTerm(o))),
  )
  const select = selectors[0]
  const choice = select?.selectedOptions[0]
  if (
    selectors.length !== 1 ||
    select.multiple ||
    !choice ||
    choice.closest('[hidden],[aria-hidden="true"]')
  )
    throw new Error('Check the academic term in Personal Checklist.')
  const term = optionTerm(choice)
  const tables = document.querySelectorAll('[id="mainForm:personalChecklistTable"]')
  const table = tables[0]
  if (tables.length !== 1 || !(table instanceof HTMLTableElement) || !visible(table))
    throw new Error('Check the Personal Checklist table.')
  const rows = [...table.rows].filter(visible)
  const first = rows[0]
  if (first) {
    const activity = cell(first.cells[0])
    const period = cell(first.cells[1])
    const header = /^Subject Registration Activities$/i.test(activity)
    const times = /^Registration Period(?: \(in 24-hour clock time\))?$/i.test(period)
    const explicitHeaders = first.closest('thead') || [...first.cells].every((c) => c.tagName === 'TH')
    if ((header || times || explicitHeaders) && !(header && times))
      throw new Error('Check the registration period headings in Personal Checklist.')
  }
  const matches = rows.filter((row) => {
    const activity = cell(row.cells[0])
    return (
      /^Subject Registration(?:\s*[-–—]\s*.+)?$/i.test(activity) &&
      !/\b(?:mock|adjustment|add|drop)\b/i.test(activity)
    )
  })
  if (matches.length !== 1) throw new Error('No unique Subject Registration period found.')
  const range = cell(matches[0].cells[1]).split(/ to /i)
  const result = { term, startAt: readTime(range[0]), endAt: readTime(range[1] ?? '') + minute }
  if (range.length !== 2 || windowPhase(result, term) === 'unknown')
    throw new Error('Check the academic term and registration dates in Personal Checklist.')
  return result
}
