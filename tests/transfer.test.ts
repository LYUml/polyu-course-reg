import { describe, expect, it } from 'vitest'
import { parsePlanText } from '../src/plan-transfer'

const plan = {
  name: 'Plan A',
  term: '2026-27 Semester 2',
  finish: 'preview',
  onUnavailable: 'pause',
  subjects: [
    {
      id: 'switch',
      code: 'COMP1234',
      from: { group: '201', components: ['SEM001'], approval: true },
      choices: [
        { group: '202', components: ['SEM002'] },
        { group: '203', components: ['SEM003'] },
      ],
      waitlist: false,
    },
    { id: 'add', code: 'BSE2345', choices: [{ group: '222', components: ['LEC002'] }], waitlist: true },
  ],
}

describe('plan transfer', () => {
  it('keeps the imported term, ranked steps and preferences', () => {
    const text = '\uFEFF' + JSON.stringify(plan, null, 2)
    expect(parsePlanText(text, '2025-26 Semester 1')).toEqual(plan)
  })
  it('shows a blank-term draft in the current term only when available', () => {
    const text = JSON.stringify({ ...plan, term: '' })
    expect(parsePlanText(text, plan.term)).toEqual(plan)
    expect(() => parsePlanText(text)).toThrow(/academic term/)
  })
  it('accepts 500 KB exactly and checks byte length for non-ASCII text', () => {
    const atLimit = JSON.stringify(plan).padEnd(500_000)
    expect(parsePlanText(atLimit)).toEqual(plan)
    expect(() => parsePlanText(atLimit + ' ')).toThrow(/500 KB/)
    expect(() => parsePlanText(atLimit.replace('A', '課'))).toThrow(/500 KB/)
  })
  it('rejects malformed JSON, unexpected actions, and incomplete switches', () => {
    expect(() => parsePlanText('alert(1)')).toThrow(/Invalid JSON/)
    expect(() => parsePlanText(JSON.stringify({ ...plan, script: 'alert(1)' }))).toThrow()
    const change = { ...plan.subjects[0], choices: [{ group: '*', components: [] }] }
    expect(() => parsePlanText(JSON.stringify({ ...plan, subjects: [change] }))).toThrow(/exact group/)
  })
})
