import { describe, expect, it } from 'vitest'
import { conflicts, matches, overlaps, validate, type Plan, type Slot, type Subject } from '../src/plan'

const classTime: Slot = { day: 1, start: 540, end: 600 }

function subject(code = 'COMP1234'): Subject {
  return {
    id: 'id-' + code,
    code,
    waitlist: false,
    choices: [
      { group: '101', components: ['LEC001', 'TUT002'], slots: [{ ...classTime }] },
      { group: '102', components: [] },
    ],
  }
}

function plan(...subjects: unknown[]) {
  return { name: 'Plan A', term: '2026-27 Semester 2', subjects }
}

describe('plan imports', () => {
  it('preserves course titles without accepting control characters or arbitrary metadata', () => {
    expect(validate(plan({ ...subject(), title: 'Computer Networks' }))).toEqual([])
    for (const title of [false, null, 'x'.repeat(301), 'Course\u0000title', { link: 'untrusted' }])
      expect(validate(plan({ ...subject(), title }))).toHaveLength(1)
  })
  it('accepts an empty draft and complete JSON plans with ordered alternatives', () => {
    const draft: Plan = { name: '选课', term: '', subjects: [] }
    expect(validate(draft)).toEqual([])
    const saved = plan(subject(), { ...subject('BSE0001'), choices: [{ group: '*', components: [] }] })
    expect(validate(JSON.parse(JSON.stringify(saved)))).toEqual([])
  })

  it('requires a consecutive academic year and supported term', () => {
    for (const term of ['2026-27 Semester 1', '2026-27 Semester 2', '2099-00 Summer Term'])
      expect(validate({ ...plan(), term })).toEqual([])
    for (const term of [null, true, '2025-27 Semester 2', '2026-27 Semester 3', 'Semester 2'])
      expect(validate({ ...plan(), term }).length).toBeGreaterThan(0)
  })

  it('rejects malformed top-level values, unexpected fields and excessive input', () => {
    for (const value of [
      null,
      {},
      5,
      false,
      [],
      { ...plan(), name: '  ' },
      { ...plan(), subjects: {} },
      { ...plan(), script: 'something' },
      JSON.parse('{"name":"x","term":"","subjects":[],"__proto__":{}}'),
      plan({ ...subject(), choices: new Array(1000000) }),
      plan({ ...subject(), choices: new Array(1) }),
    ])
      expect(validate(value).length).toBeGreaterThan(0)
  })

  it('rejects repeated IDs, repeated subject codes and duplicate fallback combinations', () => {
    expect(validate(plan(subject(), { ...subject('BSE0001'), id: subject().id }))).toHaveLength(1)
    expect(validate(plan(subject(), subject('comp1234')))).toHaveLength(1)
    const s = subject()
    s.choices.push({ group: '101', components: ['tut002', 'lec001'] })
    expect(validate(plan(s))).toHaveLength(1)
  })

  it('requires explicit group, component and waitlist intent', () => {
    for (const s of [
      null,
      { ...subject(), id: '' },
      { ...subject(), code: '*' },
      { ...subject(), waitlist: 'false' },
      { ...subject(), choices: [] },
      { ...subject(), choices: [{ group: '1' }] },
    ])
      expect(validate(plan(s)).length).toBeGreaterThan(0)
    for (const bad of [
      null,
      { group: '' },
      { group: '10*' },
      { components: ['*'] },
      { components: [1] },
      { components: ['T1', 't1'] },
      { wildcard: true },
    ]) {
      const choice = bad && { group: '101', components: [], ...bad }
      expect(validate(plan({ ...subject(), choices: [choice] })).length).toBeGreaterThan(0)
    }
  })

  it('validates day, minute boundaries and nonempty, distinct teaching weeks', () => {
    const withSlot = (slot: unknown) =>
      plan({ ...subject(), choices: [{ group: '101', components: [], slots: [slot] }] })
    expect(validate(withSlot({ day: 7, start: 0, end: 1440, weeks: [1, 3] }))).toEqual([])
    for (const bad of [
      { day: 0 },
      { day: 8 },
      { start: -1 },
      { end: 540 },
      { end: 1441 },
      { start: 1.5 },
      { weeks: [] },
      { weeks: [0] },
      { weeks: [2, 2] },
      { weeks: ['2'] },
    ])
      expect(validate(withSlot({ ...classTime, ...bad }))).toHaveLength(1)
  })
})

describe('session changes', () => {
  const from = { group: '101A', components: ['LEC001', 'TUT001'], approval: false }
  const target = { group: '101A', components: ['LEC001', 'TUT002'] }
  const change = { ...subject(), from, choices: [target] }

  it('allows a different tutorial in the same group and a new group with identical components', () => {
    for (const approval of [false, true]) {
      const choices = [target, { group: '102', components: from.components }]
      expect(validate(plan({ ...change, from: { ...from, approval }, choices }))).toEqual([])
    }
  })

  it('requires an explicit current session and a boolean approval status', () => {
    for (const invalid of [
      undefined,
      null,
      { group: from.group, components: from.components },
      { ...from, group: '*' },
      { ...from, components: [] },
      { ...from, components: ['*'] },
      { ...from, components: ['LEC001', 'lec001'] },
      { ...from, approval: 'false' },
      { ...from, autoDrop: true },
    ])
      expect(validate(plan({ ...change, from: invalid }))).toHaveLength(1)
  })

  it('rejects wildcard and unchanged targets even as a fallback', () => {
    for (const invalid of [
      { ...target, group: '*' },
      { ...target, components: [] },
      { ...target, components: ['*'] },
      { group: '101a', components: ['tut001', 'lec001'] },
    ]) {
      expect(validate(plan({ ...change, choices: [invalid] }))).toHaveLength(1)
      expect(validate(plan({ ...change, choices: [target, invalid] }))).toHaveLength(1)
    }
  })

  it('round-trips a mixed strategy, accepts older plans and rejects unknown failure policies', () => {
    const saved = plan(subject('BSE1001'), change, subject('BSE1003'))
    expect(validate(saved)).toEqual([])
    for (const onUnavailable of ['pause', 'continue'])
      expect(validate(JSON.parse(JSON.stringify({ ...saved, onUnavailable })))).toEqual([])
    for (const onUnavailable of [false, null, 2, 'retry', ''])
      expect(validate({ ...saved, onUnavailable })).toHaveLength(1)
  })
})

describe('matching a single component combination', () => {
  const fixed = { group: '101a', components: ['LEC001', 'TUT002'] }

  it('ignores case, order and surrounding whitespace but preserves tokens', () => {
    expect(matches(fixed, ' 101A ', ['tut002 ', 'lec001'])).toBe(true)
    expect(matches(fixed, '101', fixed.components)).toBe(false)
    expect(matches(fixed, '101A', ['LEC001', 'TUT02'])).toBe(false)
  })

  it('rejects partial selections, duplicates and extra components', () => {
    for (const items of [[], ['LEC001'], ['LEC001', 'LEC001'], [...fixed.components, 'LAB001']])
      expect(matches(fixed, '101A', items)).toBe(false)
  })

  it('handles group and component wildcards independently', () => {
    expect(matches({ ...fixed, group: '*' }, '102', fixed.components)).toBe(true)
    expect(matches({ ...fixed, group: '*' }, '102', ['LEC001'])).toBe(false)
    expect(matches({ group: '101', components: [] }, '101', ['LAB2'])).toBe(true)
    expect(matches({ group: '101', components: [] }, '201', ['LAB2'])).toBe(false)
    expect(matches({ group: '*', components: [] }, '', ['LAB2'])).toBe(false)
  })
})

describe('timetable', () => {
  it('allows back-to-back classes and different days', () => {
    expect(overlaps([classTime], [{ ...classTime, day: 2 }])).toBe(false)
    expect(overlaps([classTime], [{ ...classTime, start: 600, end: 700 }])).toBe(false)
    expect(overlaps([classTime], [{ ...classTime, start: 599, end: 700 }])).toBe(true)
  })

  it('respects teaching weeks and assumes all weeks when absent', () => {
    const odd = { ...classTime, weeks: [1, 3, 5] }
    expect(overlaps([odd], [{ ...classTime, weeks: [2, 4] }])).toBe(false)
    expect(overlaps([odd], [{ ...classTime, weeks: [2, 3] }])).toBe(true)
    expect(overlaps([odd], [classTime])).toBe(true)
    expect(overlaps([classTime], [odd])).toBe(true)
  })

  it('checks primary choices only and reports each conflicting pair once', () => {
    const a = subject()
    const b = subject('BSE1234')
    expect(conflicts([a, b])).toEqual(['COMP1234 and BSE1234 overlap.'])
    b.choices.reverse()
    expect(conflicts([a, b])).toEqual([])
    a.choices[0]!.slots!.push({ ...classTime, start: 550 })
    expect(conflicts([a, b])).toEqual(['COMP1234 has overlapping class times.'])
  })
})
