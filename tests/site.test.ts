// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf"}
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, capture, status, openPreview, type Action } from '../src/site'
import fixture from './fixtures/mock.html?raw'

const mock = location.pathname
const live = mock.replace('mock-', '')
const term = '2026-27 Semester 2'
const group = '221'
const components = ['LEC001', 'TUT002']
const field = <T extends HTMLElement = HTMLInputElement>(key: string) =>
  document.getElementById('mainForm:' + key) as T
const table = (key: string) => field<HTMLTableElement>(key)
const cart = () => table('selectedSubjectTable').tBodies[0].rows
const groups = () => field<HTMLSelectElement>('basicSearchTable:0:basicSearchSubjectGroup_')
const box = (i: number) => field('ComponentTable:' + i + ':selectCompSelected_')

let request: Action
function run(step: Action['step'], overrides: Partial<Action> = {}) {
  return act({ ...request, step, ...overrides })
}
function search() {
  expect(run('search').state).toBe('wait')
  vi.advanceTimersByTime(20)
}
function open() {
  search()
  expect(run('open')).toMatchObject({ state: 'wait', group: request.group })
  expect(status().entry).toBe('components')
}

beforeEach(() => {
  vi.useFakeTimers()
  history.replaceState(null, '', mock)
  // Mount the same synthetic page as the browser tests, with fresh script scope per test.
  const page = new DOMParser().parseFromString(fixture, 'text/html')
  const script = page.querySelector('script')!
  script.remove()
  document.body.replaceWith(document.importNode(page.body, true))
  new Function(script.textContent!)()
  request = {
    step: 'search',
    mode: 'mock',
    term,
    group,
    busy: [],
    subject: { code: 'COMP1234', id: 's1', waitlist: false, choices: [{ group, components }] },
  }
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  expect(document.body.dataset.unsafe).toBeUndefined()
})

describe('page and session guards', () => {
  it('requires the Mock receipt URL, success heading and disclaimer to show completion', () => {
    const receipt = mock.replace('select-subject', 'preview-confirmation')
    const heading = '<h2>Mock Subject Registration Completed!</h2>'
    const body =
      '<p>You have successfully completed the Mock Subject Registration. Your subjects will <b>NOT</b> be recorded in your cumulative subject registration record.</p>'
    document.body.innerHTML = heading + body
    expect(status().entry).not.toBe('mockComplete')
    history.replaceState(null, '', receipt.replace('mock-', ''))
    expect(status().entry).not.toBe('mockComplete')
    history.replaceState(null, '', receipt)
    expect(status()).toEqual({ entry: 'mockComplete', mode: 'mock', term: '' })
    for (const html of [
      heading,
      body,
      heading + body + ' NOT YET COMPLETED',
      heading + body + ' Session expired',
      heading + body + ' You are in a queue',
      heading + body + '<input id="mainForm:confirmButton" value="Confirm">',
    ]) {
      document.body.innerHTML = html
      expect(status().entry).not.toBe('mockComplete')
    }
  })

  it('requires an exact registration route, active mode and term', () => {
    expect(status()).toEqual({ mode: 'mock', entry: 'search', term })
    expect(() => capture()).toThrow()
    expect(() => run('search', { mode: 'live' })).toThrow()
    expect(() => run('search', { term: '2026-27 Semester 1' })).toThrow()
    history.replaceState(null, '', mock.replace('select-subject', 'select-acad-year-sem'))
    expect(() => run('search')).toThrow()
    history.replaceState(null, '', '/eStudent/secure/home.jsf')
    expect(status().mode).toBe('none')
    expect(() => run('search')).toThrow()
    expect(field('basicSearchSubjectCode').value).toBe('')
  })

  it('blocks missing term and background tabs', () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValueOnce('hidden')
    expect(() => run('search')).toThrow()
    document.querySelector('p')!.remove()
    expect(status().term).toBe('')
    expect(() => run('search', { term: '' })).toThrow()
  })

  it.each([
    ['queue', 'You are in a queue'],
    ['expired', 'Your session has expired.'],
    ['login', 'Sign in with your NetID'],
    ['closed', 'Subject registration is closed.'],
  ])('pauses at %s even with a stale component screen', (state, alert) => {
    open()
    document.body.prepend(alert)
    expect(status().entry).toBe(state)
    expect(() => capture()).toThrow()
    expect(() => run('pick')).toThrow()
    expect(box(0).checked).toBe(false)
    expect(cart()).toHaveLength(0)
  })

  it('refuses an unverifiable cart or waitlist', () => {
    table('waitListSubjectTable').rows[0].cells[1].textContent = 'Unknown'
    expect(() => run('search')).toThrow()
    table('selectedSubjectTable').remove()
    expect(() => run('search')).toThrow()
  })

  it.each(['selectedSubjectTable', 'waitListSubjectTable'])('skips an existing subject in %s', (key) => {
    const row = table(key).tBodies[0].insertRow()
    row.insertCell()
    row.insertCell().textContent = 'COMP1234'
    expect(run('search').state).toBe('skip')
    expect(field('basicSearchSubjectCode').value).toBe('')
    expect(row.isConnected).toBe(true)
  })
})

describe('search and ranked group matching', () => {
  it.each(['221(0(W=4))', '221(0) (W=2)', '221(0 W=3)'])(
    'recognizes waitlist group %s only with opt-in',
    (label) => {
      search()
      groups().options[0].text = label
      expect(run('open').state).toBe('skip')
      request.subject.waitlist = true
      expect(run('open').group).toBe('221')
    },
  )
  it('waits for AJAX and distinguishes missing results from empty results', () => {
    request.subject.code = 'unknown'
    run('search')
    expect(field('basicSearchSubjectCode').value).toBe('UNKNOWN')
    expect(run('open').state).toBe('missing')
    vi.advanceTimersByTime(20)
    expect(run('open').state).toBe('skip')
  })

  it('never acts on a similar code or duplicate matching rows', () => {
    search()
    const row = table('basicSearchTable').rows[1]
    row.cells[0].textContent = 'COMP1234A'
    expect(run('open').state).toBe('skip')
    row.cells[0].textContent = 'COMP1234'
    row.after(row.cloneNode(true))
    expect(() => run('open')).toThrow()
  })

  it('selects 2211 by exact label despite the 221 prefix and opaque option values', () => {
    request.subject.waitlist = true
    request.subject.choices = [
      { group: '2211', components },
      { group, components },
    ]
    request.group = '2211'
    open()
    expect(field('selectCompSubjectGroup').value).toBe('87')
    expect(capture().group).toBe('2211')
  })

  it('skips an unauthorized full group and tries the next permitted one', () => {
    search()
    request.subject.choices = [{ group: '2211', components }]
    expect(run('open').state).toBe('skip')
    request.subject.waitlist = true
    table('basicSearchTable').rows[1].cells[5].textContent = 'No'
    expect(run('open').state).toBe('skip')
    request.subject.choices.push({ group, components })
    expect(run('open').group).toBe(group)
  })

  it('skips disabled options and previously attempted groups', () => {
    search()
    groups().options[0].disabled = true
    expect(run('open').state).toBe('skip')
    groups().options[0].disabled = false
    expect(run('open', { omit: [group] }).state).toBe('skip')
    groups().disabled = true
    expect(run('open').state).toBe('skip')
  })

  it('rejects duplicate group labels and a changed action button', () => {
    search()
    groups().options[1].text = '221(3)'
    expect(() => run('open')).toThrow()
    groups().options[1].remove()
    field('basicSearchTable:0:basicSearchAddSubjectButton_').value = 'Confirm'
    expect(() => run('open')).toThrow()
    expect(status().entry).toBe('search')
  })
})

describe('attended cart plans', () => {
  function registered() {
    const row = table('selectedSubjectTable').tBodies[0].insertRow()
    for (const value of ['', 'COMP1234', '3', group, 'LEC001, TUT001', 'Registered', 'Yes'])
      row.insertCell().textContent = value
    request.intent = 'cart'
    request.subject.from = { group, components: ['TUT001', 'LEC001'], approval: false }
    return row
  }
  it('opens an already displayed exact row without submitting a second search', () => {
    field('basicSearchSubjectCode').value = 'COMP'
    field('basicSearchButton').click()
    vi.advanceTimersByTime(20)
    const click = vi.spyOn(field('basicSearchButton'), 'click')
    const result = run('search', { intent: 'cart' })
    expect(result).toMatchObject({ state: 'wait', group, rank: 0 })
    expect(click).not.toHaveBeenCalled()
    expect(capture().code).toBe('COMP1234')
  })
  it('never reuses a row under an edited query', () => {
    search()
    field('basicSearchSubjectCode').value = 'BSE'
    const click = vi.spyOn(field('basicSearchButton'), 'click')
    expect(run('search', { intent: 'cart' }).group).toBeUndefined()
    expect(click).toHaveBeenCalledTimes(1)
  })
  it('refuses to resume when an existing checkbox is checked', () => {
    registered()
    open()
    box(0).checked = true
    const add = vi.spyOn(field('selectButton'), 'click')
    expect(() => run('pick', { resume: true })).toThrow(/open class changed/)
    expect(add).not.toHaveBeenCalled()
  })
  it('does not proceed if the cart contains other pending edits or the next button is Confirm', () => {
    const preview = () => openPreview('mock', term, [request.subject])
    open()
    run('pick')
    const button = field('confirmButton')
    const clicked = vi.spyOn(button, 'click').mockImplementation(() => {})
    const row = table('selectedSubjectTable').tBodies[0].insertRow()
    for (const value of ['', 'BSE2345', '3', group, 'LEC002', 'Drop', 'Yes'])
      row.insertCell().textContent = value
    expect(preview).toThrow()
    row.cells[5].textContent = 'Registered'
    button.value = 'Confirm'
    expect(preview).toThrow()
    expect(clicked).not.toHaveBeenCalled()
    button.value = 'Proceed to Preview'
    preview()
    expect(clicked).toHaveBeenCalledTimes(1)
  })
  it('never switches to a waitlist, even if imported settings opt in', () => {
    registered()
    request.subject.waitlist = true
    search()
    groups().options[0].text = '221(0)'
    expect(run('open').state).toBe('skip')
    groups().options[0].text = '221(1)'
    expect(run('open').waitlistOffered).toBe(false)
    table('ComponentTable').rows[3].cells[8].textContent = '0'
    expect(run('pick', { waitlistOffered: true }).state).toBe('fallback')
    expect(box(0).checked).toBe(false)
  })
  it.each(['missing', 'changed', 'duplicate', 'hidden', 'pending drop', 'waitlisted', 'approval'])(
    'blocks a switch when its source is %s',
    (variant) => {
      const row = registered()
      if (variant === 'missing') row.remove()
      if (variant === 'changed') row.cells[3].textContent = '222'
      if (variant === 'duplicate') row.after(row.cloneNode(true))
      if (variant === 'hidden') row.hidden = true
      if (variant === 'pending drop') row.cells[5].textContent = 'Drop'
      if (variant === 'waitlisted') table('waitListSubjectTable').tBodies[0].append(row.cloneNode(true))
      if (variant === 'approval')
        row.cells[5].textContent = 'Registered - Pre-assigned Need approval before dropping'
      const click = vi.spyOn(field('basicSearchButton'), 'click')
      expect(() => run('search')).toThrow()
      expect(click).not.toHaveBeenCalled()
    },
  )
  it('rechecks the exact registration after ticking components, before touching the cart', () => {
    const row = registered()
    open()
    const add = vi.spyOn(field('selectButton'), 'click')
    box(2).addEventListener('click', () => {
      row.cells[4].textContent = 'TUT003, LEC001'
    })
    expect(() => run('pick')).toThrow(/registered class/)
    expect(add).not.toHaveBeenCalled()
  })
  it('recognizes a complete matching backup without confusing it with a pending drop', () => {
    const row = registered()
    request.subject.choices.push({ group: '202', components: ['TUT007', 'LEC002'] })
    row.cells[3].textContent = '202'
    row.cells[4].innerHTML = 'LEC002<br>TUT007'
    row.cells[5].textContent = 'Change'
    expect(run('search')).toMatchObject({ matched: true, state: 'skip' })
    row.cells[5].textContent = 'Drop'
    expect(() => run('search')).toThrow()
  })
  it('accepts the exact new group only after a single verified cart row comes back', () => {
    const row = registered()
    const verify = () => run('verify', { selected: components, group: '222' })
    expect(verify).toThrow()
    row.cells[3].textContent = '222'
    row.cells[4].innerHTML = 'TUT002<br>LEC001'
    row.cells[5].textContent = 'Change'
    expect(verify().state).toBe('done')
    row.cells[5].textContent = 'Drop'
    expect(verify).toThrow()
    row.after(row.cloneNode(true))
    expect(verify).toThrow()
  })
  it.each(['plus', 'select', 'checkbox'])('respects aria-disabled on %s', (control) => {
    search()
    if (control === 'checkbox') {
      run('open')
      box(2).setAttribute('aria-disabled', 'true')
      expect(run('pick').state).toBe('fallback')
      expect(box(2).checked).toBe(false)
    } else {
      const element =
        control === 'plus' ? field('basicSearchTable:0:basicSearchAddSubjectButton_') : groups()
      element.setAttribute('aria-disabled', 'true')
      expect(run('open').state).toBe('skip')
    }
    expect(cart()).toHaveLength(0)
  })
})

describe('component selection and verification', () => {
  it('selects one of two lecture alternatives and verifies a pending cart row with a trailing break', () => {
    open()
    const t = table('ComponentTable')
    t.deleteRow(3)
    t.rows[2].cells[0].textContent = 'LEC002'
    box(1).value = 'LEC002'
    request.subject.choices[0].components = []
    expect(run('pick').state).toBe('fallback')
    expect(cart()).toHaveLength(0)
    request.subject.choices[0].components = ['LEC001']
    const added = run('pick')
    expect(added.selected).toEqual(['LEC001'])
    cart()[0].cells[4].textContent = 'LEC001\n'
    cart()[0].cells[5].textContent = ''
    expect(run('verify', { selected: added.selected }).state).toBe('done')
    expect(run('search').state).toBe('skip')
  })
  it('captures explicit checkbox choices and week-aware class times without changing them', () => {
    open()
    box(1).click()
    const info = capture()
    expect(info.code).toBe('COMP1234')
    expect(info.items.map((i) => [i.code, i.checked])).toEqual([
      ['LEC001', false],
      ['TUT001', true],
      ['TUT002', false],
    ])
    expect(info.items[0].slots).toEqual([
      {
        day: 1,
        start: 540,
        end: 600,
        weeks: Array.from({ length: 13 }, (_, i) => i + 1),
      },
    ])
    expect(() => run('back')).toThrow()
    expect(() => run('pick')).toThrow()
    expect(box(1).checked).toBe(true)
  })

  it('rejects unexpected group changes and duplicate component codes', () => {
    open()
    expect(() => run('pick', { group: '2211' })).toThrow()
    table('ComponentTable').rows[3].cells[0].textContent = 'TUT001'
    expect(() => capture()).toThrow()
    expect(() => run('pick')).toThrow()
  })

  it('falls back on disabled or full components and never silently substitutes a tutorial', () => {
    open()
    box(2).disabled = true
    expect(run('pick').state).toBe('fallback')
    box(2).disabled = false
    table('ComponentTable').rows[3].cells[8].textContent = '0'
    expect(run('pick').state).toBe('fallback')
    expect(box(0).checked).toBe(false)
    expect(run('back').state).toBe('wait')
    expect(status().entry).toBe('search')
    expect(cart()).toHaveLength(0)
  })

  it('requires exact codes for ambiguous components, resolves a single choice automatically', () => {
    request.subject.choices = [{ group: '*', components: [] }]
    open()
    expect(run('pick').state).toBe('fallback')
    run('back')
    request.subject.code = 'BSE2345'
    request.group = '222'
    open()
    expect(run('pick').selected).toEqual(['LEC002'])
  })

  it.each([{ list: ['LEC001'] }, { list: ['TUT002'] }, { list: ['LEC001', 'TUT001', 'TUT002'] }])(
    'rejects incomplete or conflicting component sets ($list)',
    ({ list }) => {
      open()
      request.subject.choices = [{ group, components: list }]
      expect(run('pick').state).toBe('fallback')
      expect(capture().items.some((i) => i.checked)).toBe(false)
      expect(cart()).toHaveLength(0)
    },
  )

  it.each(['0', '', '?', 'W=2'])(
    'keeps Official Seats only out of an unavailable class (%s) even with waitlisting offered',
    (vacancies) => {
      history.replaceState(null, '', live)
      request.mode = 'live'
      request.intent = 'cart'
      search()
      const opened = run('open')
      expect(opened.waitlistOffered).toBe(true)
      table('ComponentTable').rows[3].cells[8].textContent = vacancies
      expect(run('pick', { waitlistOffered: opened.waitlistOffered }).state).toBe('fallback')
      expect(box(2).checked).toBe(false)
      expect(cart()).toHaveLength(0)
    },
  )

  it('verifies waitlist support before choosing a full component in an otherwise open group', () => {
    request.subject.waitlist = true
    search()
    table('basicSearchTable').rows[1].cells[5].textContent = 'No'
    const opened = run('open')
    expect(opened.waitlistOffered).toBe(false)
    table('ComponentTable').rows[3].cells[8].textContent = '0'
    expect(run('pick', { waitlistOffered: opened.waitlistOffered }).state).toBe('fallback')
    expect(run('pick').state).toBe('fallback')
    expect(cart()).toHaveLength(0)
  })

  it('requires both opt-in and a positive waitlist flag for a full group', () => {
    request.subject.waitlist = true
    request.group = '2211'
    request.subject.choices = [{ group: request.group, components }]
    search()
    const opened = run('open')
    expect(opened.waitlistOffered).toBe(true)
    expect(run('pick').state).toBe('fallback')
    expect(run('pick', { waitlistOffered: opened.waitlistOffered }).selected).toEqual(components)
  })

  it('skips conflicting class times and takes an approved same-group fallback', () => {
    open()
    request.busy = [{ day: 3, start: 680, end: 700, weeks: [2] }]
    expect(run('pick').state).toBe('fallback')
    expect(box(0).checked).toBe(false)
    request.subject.choices.push({ group, components: ['LEC001', 'TUT001'] })
    expect(run('pick').selected).toEqual(['LEC001', 'TUT001'])
  })

  it('verifies exact mock cart results and refuses duplicate additions', () => {
    open()
    expect(run('verify', { selected: components }).state).toBe('missing')
    const added = run('pick')
    expect(added).toMatchObject({ state: 'wait', selected: components })
    expect(added.slots).toHaveLength(2)
    expect(run('verify', { selected: added.selected }).state).toBe('done')
    expect(run('search').state).toBe('skip')
    expect(cart()).toHaveLength(1)
    cart()[0].cells[4].textContent = 'LEC001, TUT001'
    expect(() => run('verify', { selected: added.selected })).toThrow()
  })

  it('does not click a disabled cart button', () => {
    open()
    field('selectButton').disabled = true
    expect(() => run('pick')).toThrow()
    expect(cart()).toHaveLength(0)
  })

  it.each(['seat lost', 'queue appeared', 'selection changed'])(
    'checks again before Add when %s',
    (change) => {
      open()
      box(2).addEventListener('click', () => {
        if (change === 'seat lost') table('ComponentTable').rows[3].cells[8].textContent = '0'
        if (change === 'queue appeared') document.body.prepend('You are in a queue.')
        if (change === 'selection changed') box(1).checked = true
      })
      expect(() => run('pick')).toThrow()
      expect(cart()).toHaveLength(0)
    },
  )

  it('leaves live choices checked for manual review without adding to cart or previewing', () => {
    history.replaceState(null, '', live)
    request.mode = 'live'
    open()
    const add = vi.spyOn(field('selectButton'), 'click')
    expect(() => run('pick', { mode: 'mock' })).toThrow()
    expect(run('pick').state).toBe('done')
    expect(
      capture()
        .items.filter((i) => i.checked)
        .map((i) => i.code),
    ).toEqual(components)
    expect(add).not.toHaveBeenCalled()
    expect(cart()).toHaveLength(0)
  })
})
