// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www38.polyu.edu.hk/eStudent/secure/home.jsf"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { advanceEntry } from '../src/registration-entry'

const home = location.pathname
const checklist = '/eStudent/secure/my-subject-registration/personal-checklist.jsf'
const table = '<table id="mainForm:personalChecklistTable"></table>'
const mock = '/eStudent/secure/my-subject-registration/mock-subject-register-select-acad-year-sem.jsf'
const live = mock.replace('mock-', '')
const mockLink = '<a href="' + mock + '">Mock Subject Registration</a>'
const liveLink = '<a href="' + live + '">Subject Registration</a>'
const term = '2026-27 Semester 2'
const go = '<input type="submit" id="mainForm:nextButton" value=" Go ">'
const dropdown =
  '<select><option value="a">2026/27 Semester 1</option><option value="b">2026/27 Semester 2</option></select>'
const click = vi.fn()
function record(event: Event) {
  event.preventDefault()
  click(event.target)
}
function show(path: string, html: string) {
  history.replaceState({}, '', path)
  document.body.innerHTML = html
}
function semester(content = dropdown, button = go, path = mock) {
  show(path, '<form id="mainForm">Academic Year / Semester: ' + content + button + '</form>')
}
const start = () => advanceEntry('home', 'mock', term)
const choose = () => advanceEntry('semester', 'mock', term)

beforeEach(() => {
  document.addEventListener('click', record)
  click.mockClear()
})
afterEach(() => {
  document.removeEventListener('click', record)
  vi.restoreAllMocks()
})

describe('one-step registration entry', () => {
  it.each(['live', 'mock'] as const)('selects only the matching %s menu item', (mode) => {
    show(home, '<nav>' + mockLink + liveLink + '</nav>')
    advanceEntry('home', mode, term)
    expect(click).toHaveBeenCalledExactlyOnceWith(document.links[mode === 'mock' ? 0 : 1])
  })
  it.each(['live', 'mock'] as const)('opens %s from Checklist even without a suggested time', (mode) => {
    show(checklist, table + '<nav>' + mockLink + liveLink + '</nav>')
    advanceEntry('home', mode, term)
    expect(click).toHaveBeenCalledExactlyOnceWith(document.links[mode === 'mock' ? 0 : 1])
  })
  it('requires a visible Checklist and never falls back to Live when Mock is unavailable', () => {
    show(checklist, table + liveLink)
    expect(start).toThrow()
    show(checklist, '<div hidden>' + table + '</div>' + mockLink)
    expect(start).toThrow()
    expect(click).not.toHaveBeenCalled()
  })
  it.each([
    liveLink,
    mockLink + mockLink,
    mockLink.replace('Mock Subject Registration', 'Subject Registration'),
    mockLink.replace(mock, 'https://example.org' + mock),
    mockLink.replace(mock, mock + '?unexpected=1'),
    mockLink.replace(mock, mock + '#other'),
    mockLink.replace('<a ', '<a target="_blank" '),
    mockLink.replace('<a ', '<a aria-disabled="true" '),
    mockLink.replace('<a ', '<a download '),
    '<div style="display:none">' + mockLink + '</div>',
  ])('refuses ambiguous, unavailable or incorrect links (%#)', (html) => {
    show(home, html)
    expect(start).toThrow()
    expect(click).not.toHaveBeenCalled()
  })
  it('requires a matching page, saved term and active tab', () => {
    show('/eStudent/secure/other.jsf', '<div id="home-container">' + mockLink + '</div>')
    expect(start).toThrow()
    show(home, mockLink)
    expect(choose).toThrow()
    expect(() => advanceEntry('home', 'mock', '')).toThrow()
    expect(() => advanceEntry('home', 'mock', '2026-28 Semester 2')).toThrow()
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    expect(start).toThrow()
    expect(click).not.toHaveBeenCalled()
  })
  it.each([
    'You are in line',
    'Session expired',
    'Subject registration is closed',
    '<input type="password">',
  ])('stops for a gate on home, checklist or semester (%#)', (gate) => {
    show(home, gate + mockLink)
    expect(start).toThrow()
    show(checklist, gate + table + mockLink)
    expect(start).toThrow()
    semester(gate + dropdown)
    expect(choose).toThrow()
    expect(document.querySelector('select')!.value).toBe('a')
    expect(click).not.toHaveBeenCalled()
  })
  it.each(['live', 'mock'] as const)('matches displayed terms, not opaque %s values', (mode) => {
    semester(dropdown, go, mode === 'mock' ? mock : live)
    advanceEntry('semester', mode, term)
    expect(document.querySelector('select')!.value).toBe('b')
    expect(click).toHaveBeenCalledExactlyOnceWith(document.getElementById('mainForm:nextButton'))
  })
  it('supports the displayed summer term and an uppercase Go button', () => {
    semester(
      dropdown.replace('2026/27 Semester 2', '2026-27 Summer Term'),
      '<button id="mainForm:nextButton">GO</button>',
    )
    advanceEntry('semester', 'mock', '2026-27 Summer Term')
    expect(document.querySelector('select')!.value).toBe('b')
    expect(click).toHaveBeenCalledTimes(1)
  })
  it('accepts an unambiguous fixed semester', () => {
    semester('<b>2026/27 Semester 2</b>')
    choose()
    expect(click).toHaveBeenCalledExactlyOnceWith(document.getElementById('mainForm:nextButton'))
  })
  it('accepts a fixed term split between visible cells', () => {
    semester('<b>2026/27</b><span>Semester 2</span>', '<button id="mainForm:nextButton">Go</button>')
    choose()
    expect(click).toHaveBeenCalledExactlyOnceWith(document.getElementById('mainForm:nextButton'))
  })
  it.each([
    '<b hidden>2026/27 Semester 2</b>',
    '2027 unavailable. See past registration for 2026/27 Semester 2',
    '2026/27 Semester 1',
    '2026/27 Semester 2 or 2026/27 Semester 1',
    '2026/27 Semester 21',
    '2026/27 Semester 2 <select disabled></select>',
    dropdown.replace('Semester 2', 'Semester 1'),
    dropdown.replace('Semester 1', 'Semester 2'),
    dropdown.replace('value="b"', 'value="a"'),
    dropdown + dropdown,
    dropdown.replace('<select>', '<select multiple>'),
    dropdown.replace('<select>', '<select disabled>'),
    dropdown.replace('value="b"', 'value="b" hidden'),
    dropdown.replace('value="b"', 'value="b" disabled'),
    dropdown.replace('value="b"', 'value="b" style="display:none"'),
  ])('rejects missing or ambiguous semester choices (%#)', (content) => {
    semester(content)
    expect(choose).toThrow()
    expect(click).not.toHaveBeenCalled()
  })
  it.each([
    '',
    go + go,
    go.replace('Go', 'Confirm'),
    go.replace('submit', 'reset'),
    go.replace('type=', 'disabled type='),
    go.replace('type=', 'aria-disabled="true" type='),
    go.replace('type=', 'hidden type='),
    go.replace('type=', 'formaction="https://example.org/" type='),
    go.replace('type=', 'formtarget="_blank" type='),
    go.replace('nextButton', 'confirmButton'),
  ])('checks the Go action before changing the semester (%#)', (button) => {
    semester(dropdown, button)
    expect(choose).toThrow()
    expect(document.querySelector('select')!.value).toBe('a')
    expect(click).not.toHaveBeenCalled()
  })
  it('stops on a different mode or route', () => {
    semester(dropdown, go, live)
    expect(choose).toThrow()
    semester(dropdown, go, mock.replace('select-acad-year-sem', 'select-subject'))
    expect(choose).toThrow()
    expect(click).not.toHaveBeenCalled()
  })
})
