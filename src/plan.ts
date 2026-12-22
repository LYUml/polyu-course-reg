/** Local data only. Times are minutes from midnight, Monday is day 1. */
export type Slot = { day: number; start: number; end: number; weeks?: number[] }
export type Choice = { group: string; components: string[]; slots?: Slot[] }
export type Subject = {
  id: string
  code: string
  title?: string
  choices: Choice[]
  waitlist: boolean
  from?: { group: string; components: string[]; approval: boolean }
}
export type Plan = {
  name: string
  term: string
  subjects: Subject[]
  onUnavailable?: 'pause' | 'continue'
  finish?: 'cart' | 'preview' | 'review'
}

const key = (s: string) => s.trim().toUpperCase()
export function hasExactTargets(subjects: Subject[]) {
  return (
    subjects.length > 0 &&
    subjects.every(
      (s) =>
        !(s.from && s.waitlist) &&
        s.choices.length > 0 &&
        s.choices.every((c) => c.group !== '*' && c.components.length > 0),
    )
  )
}
// Existing plans use "preview" for the full flow. Only Run can start it.
export function confirmsOnRun(plan: Plan) {
  return (plan.finish ?? 'preview') === 'preview' && hasExactTargets(plan.subjects)
}
export function canResume(subject: Subject | undefined, page: import('./site').Classes) {
  const target = subject?.choices[0],
    original = page.registered
  return (
    !!subject &&
    !!subject.from &&
    !!original &&
    !!target &&
    key(subject.code) === page.code &&
    original.code === page.code &&
    original.approval === subject.from.approval &&
    matches(subject.from, original.group, original.components) &&
    key(target.group) === page.group &&
    !page.full &&
    page.items.every((x) => !x.checked) &&
    target.components.length > 0 &&
    target.components.every((c) =>
      page.items.some((x) => x.code === key(c) && !x.disabled && (x.seats ?? 0) > 0),
    )
  )
}
const byCode = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,31}$/
const byComponent = /^[A-Za-z0-9][A-Za-z0-9._/ -]{0,47}$/

function record(value: unknown, fields: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const proto = Object.getPrototypeOf(value)
  return (
    (proto === Object.prototype || proto === null) &&
    Object.keys(value).every((field) => fields.includes(field))
  )
}

function integer(n: unknown, min: number, max: number): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max
}

function validTerm(term: unknown): boolean {
  if (term === '') return true
  if (typeof term !== 'string') return false
  const year = /^(\d{4})-(\d{2}) (?:Semester [12]|Summer Term)$/.exec(term)
  return !!year && (Number(year[1]) + 1) % 100 === Number(year[2])
}

function validSlot(slot: unknown): boolean {
  if (
    !record(slot, ['day', 'start', 'end', 'weeks']) ||
    !integer(slot.day, 1, 7) ||
    !integer(slot.start, 0, 1439) ||
    !integer(slot.end, slot.start + 1, 1440)
  )
    return false
  if (!('weeks' in slot)) return true
  const w = slot.weeks
  return (
    Array.isArray(w) &&
    w.length > 0 &&
    w.length <= 53 &&
    new Set(w).size === w.length &&
    Array.from(w).every((n) => integer(n, 1, 53))
  )
}

function componentList(items: unknown): items is string[] {
  if (!Array.isArray(items) || items.length > 32) return false
  const seen = new Set<string>()
  for (const item of items) {
    if (typeof item !== 'string' || !byComponent.test(item) || seen.has(key(item))) return false
    seen.add(key(item))
  }
  return true
}

function signature(group: string, components: string[]) {
  return [key(group), ...components.map(key).sort()].join('|')
}

/** Validate a parsed JSON import before storing it or using any of its values. */
export function validate(plan: unknown): string[] {
  if (!record(plan, ['name', 'term', 'subjects', 'onUnavailable', 'finish']))
    return ['Expected a plan with name, term and subjects.']
  const errors: string[] = []
  if ('finish' in plan && plan.finish !== 'cart' && plan.finish !== 'preview' && plan.finish !== 'review')
    errors.push('Choose cart, preview or review as the last step.')
  if ('onUnavailable' in plan && plan.onUnavailable !== 'pause' && plan.onUnavailable !== 'continue')
    errors.push('Choose whether to pause or continue when an addition is unavailable.')
  if (
    typeof plan.name !== 'string' ||
    !plan.name.trim() ||
    plan.name.length > 80 ||
    /[\x00-\x1f\x7f]/.test(plan.name)
  )
    errors.push('Enter a plan name of 1–80 characters.')
  if (!validTerm(plan.term))
    errors.push('Choose an academic term such as 2026-27 Semester 2, or leave it blank.')
  if (!Array.isArray(plan.subjects) || plan.subjects.length > 64)
    return [...errors, 'Expected a list of up to 64 subjects.']

  const ids = new Set<string>()
  const codes = new Set<string>()
  for (const [i, subject] of plan.subjects.entries()) {
    const label = `Subject ${i + 1}`
    if (!record(subject, ['id', 'code', 'title', 'choices', 'waitlist', 'from'])) {
      errors.push(`${label} has an invalid format.`)
      continue
    }
    const { id, code, choices, waitlist } = subject
    if (
      'title' in subject &&
      (typeof subject.title !== 'string' ||
        subject.title.length > 300 ||
        /[\x00-\x1f\x7f]/.test(subject.title))
    )
      errors.push(label + ' has an invalid title.')
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id) || ids.has(id))
      errors.push(`${label} needs a unique ID.`)
    else ids.add(id)
    if (typeof code !== 'string' || !byCode.test(code)) {
      errors.push(`${label} needs a valid subject code.`)
      continue
    }
    if (codes.has(key(code))) errors.push(`${key(code)} already exists. Add another group as a fallback.`)
    codes.add(key(code))
    if (typeof waitlist !== 'boolean') errors.push(`${code} needs a waitlist preference.`)
    const change = 'from' in subject
    let current: string | undefined
    if (change) {
      const { from } = subject
      if (
        !record(from, ['group', 'components', 'approval']) ||
        typeof from.approval !== 'boolean' ||
        typeof from.group !== 'string' ||
        !byCode.test(from.group) ||
        !componentList(from.components) ||
        !from.components.length
      )
        errors.push(`${code} needs its current group, all current components and approval status.`)
      else current = signature(from.group, from.components)
    }
    if (!Array.isArray(choices) || choices.length === 0 || choices.length > 32) {
      errors.push(`${code} needs 1–32 choices.`)
      continue
    }
    const seen = new Set<string>()
    for (const [j, choice] of choices.entries()) {
      const prefix = `${code} choice ${j + 1}`
      if (!record(choice, ['group', 'components', 'slots'])) {
        errors.push(`${prefix} has an invalid format.`)
        continue
      }
      const { group, components, slots } = choice
      if (typeof group !== 'string' || (group !== '*' && !byCode.test(group)))
        errors.push(`${prefix} needs a group or * for any group.`)
      else if (!componentList(components)) errors.push(`${prefix} needs valid, distinct component codes.`)
      else if (change && (group === '*' || !components.length))
        errors.push(`${prefix} needs an exact group and all components for a session change.`)
      else {
        const sig = signature(group, components)
        if (sig === current)
          errors.push(`${prefix} matches the current session. Choose a different session.`)
        if (seen.has(sig)) errors.push(`${prefix} duplicates an earlier choice.`)
        seen.add(sig)
      }
      if (
        'slots' in choice &&
        (!Array.isArray(slots) || slots.length > 48 || !Array.from(slots).every(validSlot))
      )
        errors.push(`${prefix} has invalid class times or teaching weeks.`)
    }
  }
  return errors
}

/** Compare one complete component combination. The caller resolves ambiguous results. */
export function matches(choice: Choice, group: string, components: string[]): boolean {
  if (!byCode.test(group.trim()) || (choice.group !== '*' && key(choice.group) !== key(group))) return false
  const actual = components.map((s) => s.trim())
  if (!componentList(actual)) return false
  if (!choice.components.length) return true
  const expected = new Set(choice.components.map(key))
  return actual.length === expected.size && actual.every((item) => expected.has(key(item)))
}

function clash(a: Slot, b: Slot): boolean {
  return (
    a.day === b.day &&
    a.start < b.end &&
    b.start < a.end &&
    (!a.weeks || !b.weeks || a.weeks.some((week) => b.weeks!.includes(week)))
  )
}

export function overlaps(a: Slot[], b: Slot[]): boolean {
  return a.some((x) => b.some((y) => clash(x, y)))
}

/** Check primary choices only. Missing times provide no evidence of a conflict. */
export function conflicts(subjects: Subject[]): string[] {
  const warnings: string[] = []
  for (const [i, subject] of subjects.entries()) {
    const times = subject.choices[0]?.slots
    if (!times?.length) continue
    if (times.some((x, j) => times.some((y, k) => k > j && clash(x, y))))
      warnings.push(`${subject.code} has overlapping class times.`)
    for (const previous of subjects.slice(0, i)) {
      if (overlaps(times, previous.choices[0]?.slots ?? []))
        warnings.push(`${previous.code} and ${subject.code} overlap.`)
    }
  }
  return warnings
}
