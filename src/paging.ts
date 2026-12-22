import { catalog, status, type Catalog, type Mode } from './site'

const field = (name: string) => document.getElementById('mainForm:' + name)
const visible = (el: HTMLElement) =>
  !el.closest('[hidden],[aria-hidden=true]') &&
  (!el.checkVisibility || el.checkVisibility({ visibilityProperty: true })) &&
  getComputedStyle(el).display !== 'none'
const disabled = (el: HTMLElement) =>
  !visible(el) ||
  el.matches(
    ':disabled,[disabled],[aria-disabled=true],.rich-datascr-button-dsbld,.rich-datascr-button-disabled',
  )
const results = () => field('basicSearchTable') as HTMLTableElement | null
const codes = () =>
  Array.from(results()?.rows ?? [])
    .slice(1)
    .flatMap((r) => {
      const c = r.cells[0]
      if (!c || !visible(c) || !visible(r)) return []
      const code = (c.innerText ?? c.textContent ?? '').trim().toUpperCase()
      return /^[A-Z0-9][A-Z0-9._/-]{0,31}$/.test(code) ? [code] : []
    })
const changed = 'The search changed. Check Basic Search in eStudent.'
// Read only the number strip attached to Basic Search. RichFaces generates a
// different component id for some builds and can render a sliding number range.
function pager() {
  const tab = field('basicSearchTab'),
    table = results()
  if (!tab || !table || !tab.contains(table) || !visible(table)) return
  const matches = Array.from(
    tab.querySelectorAll<HTMLTableElement>('table[id^="mainForm:"][id$="_table"]'),
  ).filter(
    (t) =>
      t.rows.length === 1 &&
      visible(t) &&
      !!(t.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      t.textContent?.includes('«') &&
      t.textContent.includes('»'),
  )
  if (!matches.length) return
  if (matches.length !== 1) throw new Error('Check the page numbers in Basic Search.')
  const cells = Array.from(matches[0].rows[0].cells)
  const number = (c: HTMLTableCellElement) => Number(c.textContent?.trim())
  const pages = cells.filter((c) => /^[1-9]\d*$/.test(c.textContent?.trim() || ''))
  if (!pages.length) return
  const active = pages.filter((c) =>
    c.matches('.rich-datascr-act,[aria-current=page],.rich-datascr-active'),
  )
  const find = (s: string) => cells.find((c) => c.textContent?.trim() === s)
  const next = find('»')
  const last = number(pages.at(-1)!)
  let current = active.length === 1 ? number(active[0]) : 0
  if (!current) {
    // Some themes omit the active class. The row index is global, zero based.
    const offset = table.rows[1]?.cells[0]?.id.match(/^mainForm:basicSearchTable:(\d+):/)
    if (offset && Number(offset[1]) === 0) current = 1
    else if (next && disabled(next)) current = last
    else if (offset && table.rows.length > 1) current = 1 + Number(offset[1]) / (table.rows.length - 1)
  }
  if (
    !pages.some((c) => number(c) === current) ||
    pages.some((c, i) => i > 0 && number(c) !== number(pages[i - 1]) + 1)
  )
    throw new Error('Cannot identify the current results page.')
  const hasNext = current < last || !!(next && !disabled(next))
  return {
    current,
    last,
    hasNext,
    cell: (to: number) =>
      pages.find((c) => number(c) === to) ??
      (to === 1 ? find('««') : to === current + 1 ? next : to === current - 1 ? find('«') : undefined),
  }
}

export function pagedCatalog(): Catalog {
  const data = catalog()
  data.subjects = data.subjects.filter((x) => x.groups.some((g) => !g.full))
  if (
    data.empty ||
    !data.query ||
    field('basicSearchButton')?.matches(':disabled') ||
    /<\s*ERROR\s*>/i.test(document.body.innerText)
  )
    return data
  const p = pager()
  if (!p) return data
  const rows = codes()
  if (!rows.length || !rows.some((c) => c.startsWith(data.query)))
    return { query: data.query, subjects: [] }
  const { current, last, hasNext } = p
  return {
    ...data,
    pagination: { current, last, hasNext },
    subjects: data.subjects.map((s) => ({ ...s, page: current })),
  }
}
export type Turn = { from: number; to: number; query: string }
export async function turnPage({
  term,
  mode,
  from,
  to,
  query,
}: Turn & { mode: Mode; term: string }): Promise<Catalog> {
  function check() {
    const site = status()
    if (
      !term ||
      mode === 'none' ||
      site.mode !== mode ||
      site.term !== term ||
      site.entry !== 'search' ||
      document.visibilityState === 'hidden' ||
      !query ||
      (field('basicSearchSubjectCode') as HTMLInputElement | null)?.value.trim().toUpperCase() !== query
    )
      throw new Error(changed)
  }
  check()
  const before = pagedCatalog()
  const p = pager()
  const cell = p?.cell(to)
  if (
    !Number.isSafeInteger(to) ||
    to < 1 ||
    to === from ||
    before.pagination?.current !== from ||
    !p ||
    !cell ||
    disabled(cell)
  )
    throw new Error('Cannot open the requested results page.')
  const previous = codes().join('|')
  return await new Promise<Catalog>((resolve, reject) => {
    const finish = () => {
      observer.disconnect()
      clearTimeout(quiet)
      clearTimeout(limit)
      document.removeEventListener('visibilitychange', read)
    }
    function read() {
      try {
        check()
        if (field('basicSearchButton')?.matches(':disabled')) return
        const rows = codes()
        if (!rows.length || rows.join('|') === previous) return
        if (!rows.some((c) => c.startsWith(query))) throw new Error(changed)
        const data = pagedCatalog()
        if (data.pagination?.current === from || !data.pagination) return
        if (data.pagination.current !== to) throw new Error(changed)
        finish()
        resolve(data)
      } catch (e) {
        finish()
        reject(e)
      }
    }
    let quiet = 0
    const observer = new MutationObserver(() => {
      clearTimeout(quiet)
      quiet = window.setTimeout(read, 45)
    })
    const limit = window.setTimeout(() => {
      finish()
      reject(new Error('Page ' + to + ' did not load. Check eStudent.'))
    }, 8000)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['disabled', 'hidden', 'class'],
    })
    document.addEventListener('visibilitychange', read)
    cell.click()
  })
}
