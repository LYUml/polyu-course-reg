// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pagedCatalog, turnPage } from '../src/paging'
import fixture from './fixtures/mock.html?raw'

const request = { query: 'COMP', from: 1, to: 2, mode: 'mock' as const, term: '2026-27 Semester 2' }
const field = (name: string) => document.getElementById('mainForm:' + name)!
const results = () => field('basicSearchTable') as HTMLTableElement
const clicks = vi.fn()

function attachPager(current = 1, outside = false) {
  const pager = document.createElement('table')
  pager.id = 'mainForm:j_id116_table'
  pager.className = 'rich-datascr-table'
  const row = pager.insertRow()
  for (const text of ['««', '«', '', '1', '2', '3', '', '»', '»»']) {
    const td = row.insertCell()
    td.textContent = text
    if (!text) continue
    if (Number(text)) td.className = Number(text) === current ? 'rich-datascr-act' : 'rich-datascr-inact'
    else {
      const disabled = text.startsWith('«') ? current === 1 : current === 3
      td.className = disabled ? 'rich-datascr-button-dsbld' : 'rich-datascr-button'
    }
  }
  if (outside) field('basicSearchTab').before(pager)
  else results().before(pager)
  return row.cells
}

beforeEach(() => {
  vi.useFakeTimers()
  const page = new DOMParser().parseFromString(fixture, 'text/html')
  const script = page.querySelector('script')!
  script.remove()
  document.body.replaceWith(document.importNode(page.body, true))
  new Function(script.textContent!)()
  document.getElementById('stage')!.id = 'mainForm:basicSearchTab'
  const input = field('basicSearchSubjectCode') as HTMLInputElement
  input.value = request.query
  field('basicSearchButton').click()
  vi.advanceTimersByTime(20)
  clicks.mockClear()
  document.body.addEventListener('click', (event) => clicks(event.target), true)
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  expect(document.body.dataset.unsafe).toBeUndefined()
})

describe('Basic Search paging', () => {
  it('keeps ordinary results unchanged and ignores a pager outside Basic Search', async () => {
    const plain = pagedCatalog()
    expect(plain.pagination).toBeUndefined()
    expect(plain.subjects.map((s) => s.code)).toEqual(['COMP1234', 'COMP2345'])
    attachPager(1, true)
    expect(pagedCatalog()).toEqual(plain)
    await expect(turnPage(request)).rejects.toThrow()
    expect(clicks).not.toHaveBeenCalled()
  })

  it.each([1, 2, 3])('reads RichFaces page %i without navigating', (current) => {
    attachPager(current)
    const data = pagedCatalog()
    expect(data.pagination).toEqual({ current, last: 3, hasNext: current < 3 })
    expect(data.subjects.map((s) => s.page)).toEqual([current, current])
    expect(clicks).not.toHaveBeenCalled()
  })

  it('refuses stale requests and targets outside the displayed page numbers', async () => {
    attachPager()
    for (const change of [
      { to: 0 },
      { to: 4 },
      { from: 3 },
      { query: 'BSE' },
      { term: '2026-27 Semester 1' },
      { mode: 'live' as const },
    ]) {
      await expect(turnPage({ ...request, ...change })).rejects.toThrow()
    }
    expect(clicks).not.toHaveBeenCalled()
  })

  it('does not click a disabled page or use an arrow in its place', async () => {
    const cells = attachPager()
    cells[4].className = 'rich-datascr-button-dsbld'
    cells[4].setAttribute('aria-disabled', 'true')
    await expect(turnPage(request)).rejects.toThrow()
    expect(clicks).not.toHaveBeenCalled()
  })

  it.each(['You are in a queue', 'Your session has expired.'])(
    'stops when the old pager remains behind “%s”',
    async (gate) => {
      attachPager()
      document.body.prepend(gate)
      await expect(turnPage(request)).rejects.toThrow()
      expect(clicks).not.toHaveBeenCalled()
    },
  )

  it('clicks only the requested number and waits for new rows after the page marker changes', async () => {
    const cells = attachPager()
    const body = results().tBodies[0]
    const nextRow = body.rows[1]
    nextRow.remove()
    expect(pagedCatalog().subjects[0].code).toBe('COMP1234')
    cells[4].onclick = () => {
      cells[3].className = 'rich-datascr-inact'
      cells[4].className = 'rich-datascr-act'
      window.setTimeout(() => body.replaceChildren(nextRow), 200)
    }
    const check = expect(turnPage(request)).resolves.toMatchObject({
      query: 'COMP',
      subjects: [{ code: 'COMP2345', page: 2 }],
      pagination: { current: 2, last: 3, hasNext: true },
    })
    await vi.runAllTimersAsync()
    await check
    expect(clicks).toHaveBeenCalledExactlyOnceWith(cells[4])
  })
})
