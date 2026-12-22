// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/personal-checklist.jsf"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readRegistrationWindow, windowPhase, type RegistrationWindow } from '../src/registration-window'

const path = location.pathname
const term = '2031-32 Semester 2'
const startAt = Date.UTC(2031, 11, 29, 1, 15)
const endAt = Date.UTC(2032, 0, 3, 16)
const saved = { term, startAt, endAt }
const selector =
  '<select><option>2031/32 Semester 1</option><option selected>2031/32 Semester 2</option></select>'
const header =
  '<tr><th>Subject Registration Activities</th><th>Registration Period (in 24-hour clock time)</th></tr>'
const period = '29-Dec-2031 09:15 to 3-Jan-2032 23:59'
const row = '<tr><td>Subject Registration - Ug Programmes</td><td>' + period + '</td></tr>'
const table =
  '<table id="mainForm:personalChecklistTable">' +
  header +
  '<tr><td>Adjustment</td><td>01-Aug-2031 08:00 to 02-Aug-2031 10:00</td></tr>' +
  row +
  '</table>'
const checklist = selector + table

beforeEach(() => {
  history.replaceState(null, '', path)
  document.body.innerHTML = checklist
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('Personal Checklist read-only registration period', () => {
  it('reads the selected term and the full final minute across New Year in Hong Kong', () => {
    const before = document.body.innerHTML
    expect(readRegistrationWindow()).toEqual(saved)
    expect(document.body.innerHTML).toBe(before)
    expect(document.querySelector('select')!.selectedIndex).toBe(1)
  })
  it('also handles a checklist without headings and irrelevant or hidden controls', () => {
    document.body.innerHTML =
      '<div hidden>' +
      selector +
      '</div><select><option>Other</option></select>' +
      checklist.replace(header, '').replace(row, row.replace('<tr>', '<tr style="display:none">') + row)
    expect(readRegistrationWindow()).toEqual(saved)
  })
  it('accepts a leap day, line breaks, a one-minute window and midnight in Hong Kong', () => {
    document.body.innerHTML = checklist
      .replace(period, '29-FEB-2032 0:00<br>TO&nbsp;29-Feb-2032 00:00')
      .replace(' - Ug Programmes', '')
    const midnight = Date.UTC(2032, 1, 28, 16)
    expect(readRegistrationWindow()).toEqual({ term, startAt: midnight, endAt: midnight + 60_000 })
  })
  it('does not confuse a hidden alternative, a Mock period or add/drop with initial registration', () => {
    const alternatives = [
      'Mock Subject Registration',
      'Subject Registration - Add/Drop',
      'Subject Registration - Adjustment',
    ]
    document.body.innerHTML = checklist.replace(
      row,
      alternatives.map((name) => row.replace('Subject Registration - Ug Programmes', name)).join('') +
        row.replace(period, '<span aria-hidden="true">bad</span>' + period),
    )
    expect(readRegistrationWindow()).toEqual(saved)
  })
  it.each([
    [selector, ''],
    [selector, selector + selector],
    ['<select>', '<select multiple>'],
    ['<select>', '<select style="visibility:hidden">'],
    ['option selected', 'option hidden selected'],
    ['2031/32 Semester 2', '2031/35 Semester 2'],
    ['2031/32 Semester 2', '2031/32 Semester 3'],
    [table, table + table],
    ['<table ', '<table hidden '],
    ['<table ', '<table style="opacity:0" '],
    ['Registration Period (in 24-hour clock time)', 'Deadlines'],
    ['Subject Registration Activities', 'Unknown'],
    [header, '<tr><th>Unrelated activity</th><th>Dates</th></tr>'],
    [row, row + row],
    [row, ''],
    [row, row.replace('<tr>', '<tr aria-hidden="true">')],
    [row, row.replace('<td>', '<td hidden>')],
    [period, '<span hidden>' + period + '</span>'],
    [period, '29-Dec-2031 09:15'],
    [period, period + ' to 04-Jan-2032 00:00'],
    ['29-Dec-2031', '29-Feb-2031'],
    ['29-Dec-2031', '31-Apr-2031'],
    ['29-Dec-2031', '12-Xxx-2031'],
    ['29-Dec-2031', '00-Dec-2031'],
    ['29-Dec-2031', '29-Dec-2030'],
    ['3-Jan-2032', '3-Jan-2033'],
    ['3-Jan-2032', '3-Jan-2031'],
    ['09:15', '24:00'],
    ['23:59', '23:60'],
  ])('fails closed on hidden or ambiguous data and invalid dates (%#)', (before, after) => {
    document.body.innerHTML = checklist.replace(before, after)
    expect(readRegistrationWindow).toThrow()
  })
  it.each([
    'You are in a queue',
    'Session expired',
    'Subject registration is closed',
    '<input type="password">',
  ])('rejects stale checklist data behind an access gate (%#)', (gate) => {
    document.body.insertAdjacentHTML('afterbegin', '<div>' + gate + '</div>')
    expect(readRegistrationWindow).toThrow()
  })
  it('rejects the wrong route or a background document', () => {
    history.replaceState(null, '', path + '.other')
    expect(readRegistrationWindow).toThrow()
    history.replaceState(null, '', path)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    expect(readRegistrationWindow).toThrow()
  })
})

describe('cached registration period', () => {
  it('is open only from the start through the displayed end minute', () => {
    expect(windowPhase(saved, term, startAt - 1)).toBe('early')
    expect(windowPhase(saved, term, startAt)).toBe('open')
    expect(windowPhase(saved, term, endAt - 1)).toBe('open')
    expect(windowPhase(saved, term, endAt)).toBe('ended')
    expect(windowPhase(saved, '2031-32 Semester 1', startAt)).toBe('unknown')
    expect(windowPhase(saved, term, NaN)).toBe('unknown')
  })
  it('uses Hong Kong calendar years including the last local minute of the second year', () => {
    const nextYear = Date.UTC(2032, 11, 31, 16)
    expect(windowPhase({ ...saved, endAt: nextYear }, term, nextYear - 1)).toBe('open')
    expect(windowPhase({ ...saved, endAt: nextYear + 60_000 }, term, startAt)).toBe('unknown')
  })
  it('rejects malformed cached values even if the requested term matches', () => {
    for (const value of [
      undefined,
      null,
      {},
      { ...saved, term: '2031-33 Semester 2' },
      { ...saved, term: '' },
      { ...saved, startAt: String(startAt) },
      { ...saved, startAt: Infinity },
      { ...saved, endAt: NaN },
      { ...saved, startAt: endAt },
      { ...saved, startAt: startAt + 1 },
      { ...saved, endAt: endAt - 1 },
      { ...saved, startAt: Date.UTC(2030, 0, 1) },
    ]) {
      const cached = value as RegistrationWindow | undefined
      expect(windowPhase(cached, cached?.term ?? term, startAt)).toBe('unknown')
    }
  })
})
