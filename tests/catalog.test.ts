// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  act,
  backToSearch,
  catalog,
  changeOptions,
  classes,
  enrolled,
  searchChange,
  status,
  viewChangeGroup,
  viewGroup,
} from '../src/site'
import fixture from './fixtures/mock.html?raw'

const mock = location.pathname
const term = '2026-27 Semester 2'
const code = 'COMP1234'
const field = <T extends HTMLElement = HTMLInputElement>(key: string) =>
  document.getElementById('mainForm:' + key) as T
const table = (key = 'basicSearchTable') => field<HTMLTableElement>(key)
const input = () => field('basicSearchSubjectCode')
const groups = () => field<HTMLSelectElement>('basicSearchTable:0:basicSearchSubjectGroup_')
const plus = () => field('basicSearchTable:0:basicSearchAddSubjectButton_')
const open = () => viewGroup(term, 'mock', code, '221')
const back = () => backToSearch(term, 'mock', code, '221')
const box = (n: number) => field('ComponentTable:' + n + ':selectCompSelected_')
function search() {
  input().value = code
  field('basicSearchButton').click()
  vi.advanceTimersByTime(20)
}
function addRow(subject: string) {
  const t = table()
  const row = t.rows[1].cloneNode(true) as HTMLTableRowElement
  row.cells[0].textContent = subject
  row.querySelectorAll('[id]').forEach((el) => (el.id = el.id.replace(':0:', ':' + t.rows.length + ':')))
  t.tBodies[0].append(row)
  return row
}

beforeEach(() => {
  vi.useFakeTimers()
  history.replaceState(null, '', mock)
  const page = new DOMParser().parseFromString(fixture, 'text/html')
  const script = page.querySelector('script')!
  script.remove()
  document.body.replaceWith(document.importNode(page.body, true))
  new Function(script.textContent!)()
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  expect(document.body.dataset.unsafe).toBeUndefined()
})

describe('visible Basic Search results', () => {
  it('returns visible titles, exact group labels and counts without selecting anything', () => {
    search()
    table().rows[1].cells[1].innerHTML = '<a href="/private">Data   Structures</a>'
    groups().options[1].text = '2211 (0(W=2))'
    const ap = addRow('DEMO1A23')
    ap.cells[1].textContent = 'Social Science'
    ap.cells[5].textContent = 'No'
    ap.querySelector('select')!.innerHTML = '<option value="opaque">2000(200)</option>'
    input().value = ''
    const before = document.body.innerHTML
    const click = vi.spyOn(HTMLElement.prototype, 'click')
    const result = catalog()
    expect(result).toEqual({
      query: '',
      subjects: [
        {
          code,
          title: 'Data Structures',
          waitlist: true,
          groups: [
            { group: '221', seats: 12, full: false },
            { group: '2211', seats: 0, full: true },
          ],
        },
        {
          code: 'DEMO1A23',
          title: 'Social Science',
          waitlist: false,
          groups: [{ group: '2000', seats: 200, full: false }],
        },
      ],
    })
    expect(JSON.stringify(result)).not.toContain('private')
    expect(document.body.innerHTML).toBe(before)
    expect(click).not.toHaveBeenCalled()
    input().value = ' demo '
    expect(catalog()).toEqual({ query: 'DEMO', subjects: [result.subjects[1]] })
    input().value = 'AM'
    expect(catalog()).toEqual({ query: 'AM', subjects: [] })
  })

  it('distinguishes an outstanding lookup, no records and an inactive search table', () => {
    input().value = 'ELC9999'
    field('basicSearchButton').click()
    expect(catalog()).toEqual({ query: 'ELC9999', subjects: [] })
    vi.advanceTimersByTime(20)
    expect(catalog()).toEqual({ query: 'ELC9999', subjects: [], empty: true })
    search()
    field('basicSearchButton').disabled = true
    expect(catalog().subjects).toEqual([])
    field('basicSearchButton').disabled = false
    table().hidden = true
    expect(catalog().subjects).toEqual([])
    expect(open).toThrow()
  })

  it('skips duplicate, hidden, blocked and malformed rows even when one valid row remains', () => {
    search()
    input().value = 'COMP'
    addRow(code)
    addRow('COMP2345').style.display = 'none'
    addRow('COMP3456').querySelector('select')!.disabled = true
    addRow('COMP4567').querySelector('input')!.value = 'Confirm'
    addRow('COMP5678').querySelector('input')!.hidden = true
    addRow('COMP6789').querySelector('input')!.disabled = true
    addRow('COMP7890')
    expect(catalog().subjects.map((s) => s.code)).toEqual(['COMP7890'])
    expect(open).toThrow()
  })

  it.each(['missing +', 'disabled +', 'hidden +', '+ without a group', '+ without any options'])(
    'excludes a row with %s and refuses a stale request to open it',
    (state) => {
      search()
      input().value = 'COMP'
      addRow('COMP2345')
      const click = vi.spyOn(plus(), 'click')
      if (state === 'missing +') plus().remove()
      if (state === 'disabled +') plus().disabled = true
      if (state === 'hidden +') plus().style.display = 'none'
      if (state === '+ without a group') groups().remove()
      if (state === '+ without any options') groups().replaceChildren()
      expect(catalog().subjects.map((s) => s.code)).toEqual(['COMP2345'])
      expect(open).toThrow()
      expect(click).not.toHaveBeenCalled()
    },
  )

  it('discards disabled, hidden, malformed and duplicate groups', () => {
    search()
    groups().insertAdjacentHTML(
      'beforeend',
      `
      <option>221(3)</option>
      <option disabled>222(1)</option>
      <option hidden>223(2)</option>
      <option style="display:none">224(3)</option>
      <option>225(N/A)</option>
      <optgroup disabled><option>226(4)</option></optgroup>
      <option label="227(5)" value="228">Do not use this code</option>
    `,
    )
    expect(catalog().subjects[0].groups).toEqual([
      { group: '2211', seats: 0, full: true },
      { group: '227', seats: 5, full: false },
    ])
    expect(open).toThrow()
  })

  it.each(['selectedSubjectTable', 'waitListSubjectTable'])(
    'excludes previous selections in %s after lookup',
    (key) => {
      search()
      expect(catalog().subjects).toHaveLength(1)
      const row = table(key).tBodies[0].insertRow()
      row.insertCell()
      row.insertCell().textContent = code
      expect(catalog().subjects).toEqual([])
      expect(open).toThrow()
      table(key).remove()
      expect(open).toThrow()
    },
  )
})

describe('explicit group inspection', () => {
  it('opens the explicitly chosen second result of a prefix search', () => {
    input().value = 'COMP'
    field('basicSearchButton').click()
    vi.advanceTimersByTime(20)
    expect(catalog().subjects.map((s) => s.code)).toEqual(['COMP1234', 'COMP2345'])
    viewGroup(term, 'mock', 'COMP2345', '321')
    expect(classes()).toMatchObject({
      code: 'COMP2345',
      group: '321',
      title: 'Computer Networks',
      full: false,
      items: [{ code: 'LEC003', seats: 8, checked: false }],
    })
    expect(() => backToSearch(term, 'mock', 'COMP1234', '321')).toThrow()
  })

  it.each(['mock', 'live'] as const)('reads the %s component screen and uses only + and Back', (mode) => {
    if (mode === 'live') history.replaceState(null, '', mock.replace('mock-', ''))
    search()
    const clicks: string[] = []
    document.body.addEventListener('click', (e) => clicks.push((e.target as HTMLInputElement).value))
    groups().selectedIndex = 1
    viewGroup(term, mode, code, '221')
    expect(status().entry).toBe('components')
    expect(field('selectCompSubjectGroup').value).toBe('41')
    const t = table('ComponentTable')
    t.rows[2].cells[8].textContent = '–'
    t.rows[3].cells[8].textContent = '0'
    box(1).disabled = true
    const data = classes()
    expect(data).toMatchObject({ code, group: '221', title: 'Programming Fundamentals', full: false })
    expect(data.items.map((x) => [x.code, x.checked, x.disabled, x.seats])).toEqual([
      ['LEC001', false, false, 12],
      ['TUT001', false, true, null],
      ['TUT002', false, false, 0],
    ])
    expect(data.items[0].slots[0]).toMatchObject({ day: 1, start: 540, end: 600 })
    expect(Object.keys(data.items[0]).sort()).toEqual(['checked', 'code', 'disabled', 'seats', 'slots'])
    backToSearch(term, mode, code, '221')
    expect(status().entry).toBe('search')
    expect(clicks).toEqual(['+', 'Back'])
  })

  it('rechecks group eligibility after disclosure and refuses partial matches and stale choices', () => {
    search()
    const action = vi.spyOn(plus(), 'click')
    expect(catalog().subjects).toHaveLength(1)
    expect(() => viewGroup(term, 'mock', code, '2211')).toThrow(/full/i)
    expect(() => viewGroup(term, 'mock', code, '22')).toThrow()
    expect(() => viewGroup(term, 'mock', 'COMP', '221')).toThrow()
    groups().options[0].text = '221(0)'
    expect(open).toThrow(/full/i)
    expect(action).not.toHaveBeenCalled()
  })

  it('never goes back automatically when a selection is already checked, including disabled boxes', () => {
    search()
    open()
    box(0).checked = true
    box(0).disabled = true
    expect(classes().items[0]).toMatchObject({ checked: true, disabled: true })
    expect(back).toThrow(/Back in eStudent manually/)
    expect(box(0).checked).toBe(true)
    box(0).checked = false
    expect(() => backToSearch(term, 'mock', code, '2211')).toThrow()
    expect(() => backToSearch(term, 'live', code, '221')).toThrow()
    field('backButton').value = 'Confirm'
    expect(back).toThrow()
    expect(status().entry).toBe('components')
  })

  it('checks active tab, semester, mode, session and preview even when controls remain visible', () => {
    search()
    expect(() => viewGroup('2026-27 Semester 1', 'mock', code, '221')).toThrow()
    expect(() => viewGroup(term, 'live', code, '221')).toThrow()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValueOnce('hidden')
    expect(catalog).toThrow()
    const gate = document.createElement('p')
    gate.textContent = 'You are in a queue'
    document.body.prepend(gate)
    expect(catalog).toThrow()
    expect(open).toThrow()
    gate.remove()
    open()
    field('confirmButton').value = 'Confirm'
    expect(classes).toThrow()
    expect(back).toThrow()
  })
})

describe('existing class planning', () => {
  function cart(subject = code, type = 'Registered') {
    const row = table('selectedSubjectTable').tBodies[0].insertRow()
    for (const value of ['', subject, '3', '102', 'LEC002, TUT003', type, 'No']) {
      row.insertCell().textContent = value
    }
    row.cells[0].innerHTML = '<input type="button" value="Drop">'
    return row
  }
  const lookup = () => searchChange(term, 'mock', code)
  const inspect = () => viewChangeGroup(term, 'mock', code, '221')

  it('reads only visible registered subjects, with exact components and approval status', () => {
    const row = cart()
    row.cells[4].innerHTML = 'LEC001<br>TUT002 / LAB003'
    row.cells[5].innerHTML = 'Registered - Pre-assigned<br>Need approval before dropping'
    cart('BSE2345')
    cart('BSE3456', 'Add')
    cart('COMP7890', 'Drop')
    cart('BSE5678', 'Not registered')
    cart('COMP5678').hidden = true
    const clicked = vi.spyOn(HTMLElement.prototype, 'click')
    expect(enrolled()).toEqual([
      { code, group: '102', components: ['LEC001', 'TUT002', 'LAB003'], approval: true },
      { code: 'BSE2345', group: '102', components: ['LEC002', 'TUT003'], approval: false },
    ])
    expect(clicked).not.toHaveBeenCalled()
  })

  it('excludes duplicate or incomplete registrations rather than guessing the old session', () => {
    cart()
    cart().cells[3].textContent = '103'
    cart('COMP4567').cells[4].textContent = ''
    cart('COMP7890').cells[4].textContent = 'TUT001 TUT001'
    cart('COMP5678').cells[3].textContent = ''
    expect(enrolled()).toEqual([])
    expect(lookup).toThrow()
    search()
    expect(changeOptions(code)).toBeUndefined()
    expect(inspect).toThrow()
  })

  it.each(['mock', 'live'] as const)(
    'permits a separate %s inspection without adding, dropping or confirming',
    (mode) => {
      if (mode === 'live') history.replaceState(null, '', mock.replace('mock-', ''))
      const row = cart(code, 'Registered - Pre-assigned Need approval before dropping')
      const before = row.outerHTML
      const clicks: string[] = []
      document.body.addEventListener('click', (e) => clicks.push((e.target as HTMLInputElement).value))
      const subject = {
        id: 'example',
        code,
        choices: [{ group: '221', components: ['LEC001', 'TUT002'] }],
        waitlist: false,
      }
      expect(act({ mode, term, subject, step: 'search', busy: [] })).toMatchObject({ state: 'skip' })
      searchChange(term, mode, code)
      expect(clicks).toEqual(['Search'])
      expect(input().value).toBe(code)
      vi.advanceTimersByTime(20)
      expect(catalog().subjects).toEqual([])
      expect(() => viewGroup(term, mode, code, '221')).toThrow()
      expect(changeOptions(code)).toMatchObject({
        code,
        title: 'Programming Fundamentals',
        groups: [
          { group: '221', full: false },
          { group: '2211', full: true },
        ],
      })
      expect(() => viewChangeGroup(term, mode, code, '2211')).toThrow()
      viewChangeGroup(term, mode, code, '221')
      expect(classes()).toMatchObject({ code, group: '221' })
      expect(classes().items.every((x) => !x.checked)).toBe(true)
      expect(clicks).toEqual(['Search', '+'])
      expect(row.isConnected).toBe(true)
      expect(row.outerHTML).toBe(before)
    },
  )

  it.each(['no +', 'disabled +', 'hidden +', 'cart change', 'waitlist'])(
    'rechecks %s before opening a replacement',
    (reason) => {
      const row = cart()
      search()
      expect(changeOptions(code)?.code).toBe(code)
      if (reason === 'no +') plus().remove()
      if (reason === 'disabled +') plus().disabled = true
      if (reason === 'hidden +') plus().hidden = true
      if (reason === 'cart change') row.cells[5].textContent = 'Add'
      if (reason === 'waitlist') table('waitListSubjectTable').tBodies[0].append(row.cloneNode(true))
      const clicked = vi.spyOn(HTMLElement.prototype, 'click')
      expect(changeOptions(code)).toBeUndefined()
      expect(inspect).toThrow()
      expect(clicked).not.toHaveBeenCalled()
    },
  )

  it('requires exact registration, mode, semester and a usable page for every change action', () => {
    search()
    const row = cart(code, 'Add')
    const clicked = vi.spyOn(HTMLElement.prototype, 'click')
    expect(lookup).toThrow()
    expect(inspect).toThrow()
    row.cells[5].textContent = 'Registered'
    expect(() => searchChange(term, 'mock', 'COMP')).toThrow()
    expect(() => searchChange(term, 'mock', 'COMP2345')).toThrow()
    expect(() => searchChange(term, 'live', code)).toThrow()
    expect(() => viewChangeGroup('2026-27 Semester 1', 'mock', code, '221')).toThrow()
    field('basicSearchButton').disabled = true
    expect(lookup).toThrow()
    expect(inspect).toThrow()
    field('basicSearchButton').disabled = false
    document.body.prepend('You are in a queue.')
    expect(enrolled).toThrow()
    expect(lookup).toThrow()
    expect(inspect).toThrow()
    expect(clicked).not.toHaveBeenCalled()
  })
})
