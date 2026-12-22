// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { confirmPlan, verifyLiveResult } from '../src/confirm'
import type { Subject } from '../src/plan'

const mock = location.pathname
const live = mock.replace('mock-', '')
const destination = mock.replace('select-subject', 'preview-confirmation')
const term = '2026-27 Semester 2'
const subject: Subject = {
  id: 'switch-1',
  code: 'COMP1234',
  title: 'Test title',
  from: { group: '221', components: ['LEC001', 'WKS001'], approval: true },
  waitlist: false,
  choices: [{ group: '221', components: ['LEC001', 'WKS004'] }],
}
const row = `<tr><td>To Change<br>GROUP/COMPONENT</td><td>&nbsp;</td><td>COMP1234</td>
  <td>TEST TITLE</td><td>221</td><td>WKS004<br>LEC001</td></tr>`
const preview = `<form id="mainForm" method="post" action="${destination}">
  <div>Academic Year: 2026/27 Semester 2</div>
  <p>The registration process is <strong>NOT YET COMPLETED!</strong></p>
  <table id="mainForm:selectedSubjectTable"><thead><tr>
    <th>Changes Request<br>Pending</th><th>Waitlist available if no vacancy</th>
    <th>Subject Code</th><th>Subject Title</th><th>Subject Group</th><th>Component</th>
  </tr></thead><tbody>${row}</tbody></table>
  <input type="submit" id="mainForm:confirmButton" value=" Confirm ">
  <button type="submit" id="mainForm:modifyButton">Modify</button>
</form>`
const clicked = vi.fn()
function record(e: Event) {
  e.preventDefault()
  clicked(e.target)
}
const button = () => document.getElementById('mainForm:confirmButton')!
const run = () => confirmPlan('mock', term, [subject])
function blocked(action = run) {
  expect(action).toThrow()
  expect(clicked).not.toHaveBeenCalled()
}

beforeEach(() => {
  history.replaceState(null, '', mock)
  document.body.innerHTML = preview
  document.addEventListener('click', record, true)
  clicked.mockClear()
})
afterEach(() => {
  document.removeEventListener('click', record, true)
  vi.restoreAllMocks()
})

const { from, ...addition } = subject
const add = { ...addition, id: 'add', code: 'COMP2345' }
const toAdd = row.replace('To Change<br>GROUP/COMPONENT', 'TO ADD').replace('COMP1234', add.code)

const livePreview = preview.replace(destination, destination.replace('mock-', ''))
describe.each(['mock', 'live'] as const)('%s additions after seat and cart verification', (mode) => {
  const page = mode === 'mock' ? preview : livePreview
  beforeEach(() => history.replaceState(null, '', mode === 'mock' ? mock : live))
  it.each(['Yes', 'No', '&nbsp;'])('confirms once with waitlist availability %s', (flag) => {
    document.body.innerHTML = page.replace(row, toAdd.replace('&nbsp;', flag))
    confirmPlan(mode, term, [add])
    expect(() => confirmPlan(mode, term, [add])).toThrow(/previous request/)
    expect(clicked).toHaveBeenCalledExactlyOnceWith(button())
    expect(add.waitlist).toBe(false)
  })
  it.each(['Waitlisted', 'Y', 'Yes (waitlisted)', 'Yes<img alt="waiting">'])(
    'rejects an unexpected waitlist entry %s',
    (flag) => {
      document.body.innerHTML = page.replace(row, toAdd.replace('&nbsp;', flag))
      expect(() => confirmPlan(mode, term, [add])).toThrow(/Unexpected waitlist entry for COMP2345/)
      expect(clicked).not.toHaveBeenCalled()
    },
  )
  it('checks the exact action and components even when a waitlist is offered', () => {
    const offered = toAdd.replace('&nbsp;', 'Yes')
    document.body.innerHTML = page.replace(row, offered.replace('TO ADD', 'TO DROP'))
    expect(() => confirmPlan(mode, term, [add])).toThrow(/Expected an addition for COMP2345/)
    document.body.innerHTML = page.replace(row, offered.replace('WKS004', 'WKS003'))
    blocked(() => confirmPlan(mode, term, [add]))
  })
})

describe('Live preview for the same saved plan', () => {
  beforeEach(() => history.replaceState(null, '', live))

  it('requires both the active page and the final destination to be Live', () => {
    blocked(() => confirmPlan('live', term, [subject]))
    document.body.innerHTML = livePreview
    blocked()
    blocked(() => confirmPlan('live', '2026-27 Semester 1', [subject]))
    confirmPlan('live', term, [subject])
    expect(clicked).toHaveBeenCalledExactlyOnceWith(button())
  })
  it.each([false, true])('matches mixed additions and switches with waitlist preference %s', (waitlist) => {
    document.body.innerHTML = livePreview.replace(row, row + toAdd.replace('&nbsp;', 'Yes'))
    blocked(() => confirmPlan('live', term, [subject]))
    confirmPlan('live', term, [subject, { ...add, waitlist }])
    expect(clicked).toHaveBeenCalledExactlyOnceWith(button())
  })
  it('accepts an exact addition with no waitlist and rejects a mismatched action', () => {
    document.body.innerHTML = livePreview.replace(row, toAdd)
    blocked(() => confirmPlan('live', term, [{ ...add, from }]))
    confirmPlan('live', term, [add])
    expect(clicked).toHaveBeenCalledExactlyOnceWith(button())
  })
})

describe('Official receipt after confirmation', () => {
  function receipt(type: string) {
    history.replaceState(null, '', destination.replace('mock-', ''))
    document.body.innerHTML = [
      '<p>Academic Year: 2026/27 Semester 2</p>',
      '<p>The following subject(s) have been registered successfully.</p>',
      '<p>Reference No. 000012345678</p>',
      '<h2>Registered Subject(s)</h2>',
      '<table><tr><th>Subject Code</th><th>Subject Title</th><th>Credit</th>',
      '<th>Subject Group</th><th>Component</th><th>Subject Registration Type</th></tr>',
      '<tr><td>COMP2345</td><td>TEST TITLE</td><td>3</td><td>221</td>',
      '<td>LEC001<br>WKS004</td><td>' + type + '</td></tr></table>',
    ].join('\n')
    verifyLiveResult(term, [add])
  }
  it.each(['Registered', 'Registered - Pre-assigned'])('verifies %s for this subject', (type) => {
    expect(() => receipt(type)).not.toThrow()
  })
  it.each(['', 'Pending', 'Waitlist', 'On waitlist', 'Waitlisted', 'Not registered', 'Rejected'])(
    'does not count a reference and a matching class with status "%s" as registration',
    (type) => {
      expect(() => receipt(type)).toThrow(/Check COMP2345/)
      expect(clicked).not.toHaveBeenCalled()
    },
  )
})

describe('exact Mock changes', () => {
  it('matches unordered components and dispatches at most one click per preview', () => {
    run()
    expect(() => run()).toThrow()
    expect(clicked).toHaveBeenCalledExactlyOnceWith(button())
  })
  it('checks each change by code even when the preview order differs', () => {
    const second = { ...subject, code: 'TEST2345', id: 'switch-2' }
    document.body.innerHTML = preview
      .replace(row, row + row.replace('COMP1234', second.code))
      .replaceAll('<th>', '<td>')
      .replaceAll('</th>', '</td>')
      .replace('GROUP/COMPONENT', 'GROUP / COMPONENT')
    confirmPlan('mock', term, [second, subject])
    expect(clicked).toHaveBeenCalledExactlyOnceWith(button())
  })
  it.each([live, mock + '?extra=1', mock + '#change', '/eStudent/secure/home.jsf'])(
    'refuses a different route %s',
    (route) => {
      history.replaceState(null, '', route)
      blocked()
    },
  )
  it('requires a visible tab and matching semester', () => {
    blocked(() => confirmPlan('mock', '', [subject]))
    blocked(() => confirmPlan('mock', '2026-27 Semester 1', [subject]))
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    blocked()
  })
  it.each([
    'You are in a queue',
    'Session expired',
    'Subject registration is closed',
    '<input type="password">',
    '&lt;ERROR&gt;',
    '<input type="checkbox">',
    '<input type="checkbox" checked>',
    '<input type="radio">',
    '<span role="checkbox">I agree</span>',
    '<table id="mainForm:waitListSubjectTable"><thead><tr><td>Subject Code</td></tr></thead><tbody><tr><td>COMP1234</td></tr></tbody></table>',
  ])('pauses for a gate or unverified choice (%#)', (html) => {
    document.body.insertAdjacentHTML('afterbegin', html)
    blocked()
  })
  it.each([
    ['NOT YET COMPLETED', 'COMPLETED'],
    ['<p>', '<p hidden>'],
    ['<table ', '<table style="display:none" '],
    ['Changes Request', 'Submitted Changes'],
    ['To Change', 'To Drop'],
    ['To Change', 'To Add'],
    ['GROUP/COMPONENT', 'GROUP'],
    ['&nbsp;', 'Yes'],
    ['&nbsp;', '<img alt="Waitlist">'],
    ['COMP1234', 'COMP1234A'],
    ['TEST TITLE', 'OTHER SUBJECT'],
    ['221', '2211'],
    ['WKS004', 'WKS001'],
    ['WKS004', 'WKS004 WKS004'],
    ['WKS004', 'WKS004 TUT002'],
    ['WKS004', ''],
    ['<td>221', '<td hidden>221'],
    ['<td>221', '<td colspan="2">221'],
    ['<td>221', '<td></td><td>221'],
    [row, ''],
    [row, row + row],
    ['type="submit"', 'type="reset"'],
    ['type="submit"', 'type="submit" disabled'],
    ['type="submit"', 'type="submit" aria-disabled="true"'],
    ['type="submit"', 'type="submit" style="opacity:0"'],
    [' Confirm ', ' Proceed to Preview '],
    ['>Modify<', '>Cancel<'],
    ['<button ', '<button disabled '],
    ['<button ', '<button hidden '],
    ['mainForm:modifyButton', 'mainForm:other'],
    ['method="post"', 'method="post" target="_blank"'],
    ['id="mainForm"', 'id="otherForm"'],
    ['method="post"', 'method="get"'],
    [destination, mock],
    [destination, destination.replace('mock-', '')],
    [destination, destination + '?mock=1'],
    [destination, live],
    [destination, 'https://example.invalid/'],
    ['type="submit"', 'type="submit" formmethod="get"'],
    ['type="submit"', 'type="submit" formaction="' + live + '"'],
    ['type="submit"', 'type="submit" formtarget="_blank"'],
  ])('rejects an unexpected preview or destination (%#)', (before, after) => {
    document.body.innerHTML = preview.replace(before, after)
    blocked()
  })
  it.each(['confirmButton', 'modifyButton', 'selectedSubjectTable'])('rejects duplicate %s', (id) => {
    const node = document.getElementById('mainForm:' + id)!
    node.after(node.cloneNode(true))
    blocked()
  })
  it('rejects incomplete, ambiguous, repeated, waitlisted or non-change instructions', () => {
    const target = subject.choices[0]
    const { from, ...addition } = subject
    for (const subjects of [
      [],
      [addition],
      [subject, subject],
      [{ ...subject, waitlist: true }],
      [{ ...subject, choices: [{ ...target, group: '*' }] }],
      [{ ...subject, choices: [{ ...target, components: [] }] }],
      [{ ...subject, choices: [target, { ...target, group: '222' }] }],
      [{ ...subject, choices: [from!] }],
    ])
      blocked(() => confirmPlan('mock', term, subjects))
  })
  it('stops when the second request is a duplicate or differs from the verified switch', () => {
    const second = { ...subject, code: 'TEST2345', id: 'switch-2' }
    for (const extra of [row, row.replace('COMP1234', second.code).replace('WKS004', 'WKS002')]) {
      document.body.innerHTML = preview.replace(row, row + extra)
      blocked(() => confirmPlan('mock', term, [second, subject]))
    }
  })
})
