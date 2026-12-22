import { hasExactTargets, matches, validate, type Subject } from './plan'
import { registeredType, status } from './site'

const root = 'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/'
const headings = [
  'CHANGES REQUEST PENDING',
  'WAITLIST AVAILABLE IF NO VACANCY',
  'SUBJECT CODE',
  'SUBJECT TITLE',
  'SUBJECT GROUP',
  'COMPONENT',
]
const sent = new WeakSet<HTMLElement>()
const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toUpperCase()
function requirePreview(value: unknown, reason: string): asserts value {
  if (!value) throw new Error('Confirmation stopped. ' + reason)
}
function visible(el: HTMLElement) {
  if (el.closest('[hidden], [inert], [aria-hidden="true"]')) return false
  if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    const css = getComputedStyle(p)
    if (css.display === 'none' || /hidden|collapse/.test(css.visibility) || css.opacity === '0')
      return false
  }
  return true
}
function read(el: HTMLElement) {
  if (el.innerText != null) return norm(el.innerText)
  // Text-only documents do not implement innerText or insert separators at line breaks.
  const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const parts: string[] = []
  for (let n = nodes.nextNode(); n; n = nodes.nextNode())
    if (n.parentElement && visible(n.parentElement)) parts.push(n.nodeValue ?? '')
  return norm(parts.join(' '))
}
function unique(id: string) {
  const found = document.querySelectorAll<HTMLElement>('[id="mainForm:' + id + '"]')
  requirePreview(found.length === 1 && visible(found[0]), 'Check the preview controls.')
  return found[0]
}
function button(name: 'Confirm' | 'Modify', form: HTMLFormElement) {
  const el = unique(name.toLowerCase() + 'Button')
  requirePreview(
    (el instanceof HTMLInputElement || el instanceof HTMLButtonElement) &&
      el.type === 'submit' &&
      !el.matches(':disabled') &&
      !el.closest('[disabled], [aria-disabled="true"]') &&
      (el instanceof HTMLInputElement ? norm(el.value) : read(el)) === norm(name) &&
      el.form === form,
    'Check the ' + name + ' button.',
  )
  const target = form.target || document.querySelector<HTMLBaseElement>('base[target]')?.target || '_self'
  requirePreview(
    !el.hasAttribute('formaction') &&
      !el.hasAttribute('formmethod') &&
      target.toLowerCase() === '_self' &&
      (!el.formTarget || el.formTarget.toLowerCase() === '_self'),
    'Check the form destination.',
  )
  return el
}

/** Only accept the mode chosen at launch and the choices verified during this run. */
export function confirmPlan(mode: 'mock' | 'live', term: string, subjects: Subject[]): void {
  requirePreview(mode === 'mock' || mode === 'live', 'Choose a registration mode.')
  // JSF renders Preview at the selection URL, then posts to a different page.
  const base = root + (mode === 'mock' ? 'mock-' : '') + 'subject-register-'
  const destination = base + 'preview-confirmation.jsf'
  requirePreview(
    location.href === base + 'select-subject.jsf' &&
      window.top === window &&
      document.visibilityState === 'visible',
    'Keep the matching preview active.',
  )
  requirePreview(
    term &&
      !validate({ name: 'Preview', term, subjects }).length &&
      hasExactTargets(subjects) &&
      subjects.every((s) => s.choices.length === 1),
    'Each request needs one verified group and class combination.',
  )
  const text = read(document.body)
  const page = status(text)
  requirePreview(
    page.mode === mode &&
      page.entry === 'preview' &&
      page.term === term &&
      /\bTHE REGISTRATION PROCESS IS NOT YET COMPLETED\b/.test(text) &&
      !/<\s*ERROR\s*>/.test(text),
    'Review the semester and preview message.',
  )
  const waitlists = document.querySelectorAll('[id="mainForm:waitListSubjectTable"]')
  requirePreview(
    !document.querySelector(
      'input[type="checkbox"], input[type="radio"], [role="checkbox"], [role="switch"]',
    ) &&
      (!waitlists.length ||
        (waitlists.length === 1 &&
          waitlists[0] instanceof HTMLTableElement &&
          waitlists[0].rows.length === 1 &&
          read(waitlists[0].rows[0]).includes('SUBJECT CODE'))),
    'Review any consent or waitlist choices yourself.',
  )
  const table = unique('selectedSubjectTable')
  requirePreview(
    table instanceof HTMLTableElement && table.rows.length === subjects.length + 1,
    'Unexpected number of pending requests.',
  )
  const remaining = new Map(subjects.map((s) => [norm(s.code), s]))
  for (const [index, row] of [...table.rows].entries()) {
    const cells = [...row.cells]
    requirePreview(
      visible(row) &&
        cells.length === headings.length &&
        cells.every((c) => c.colSpan === 1 && c.rowSpan === 1 && visible(c)),
      'Unexpected preview layout.',
    )
    const values = cells.map(read)
    if (index === 0) {
      requirePreview(
        headings.every((h, i) => h === values[i]),
        'Unexpected preview headings.',
      )
      continue
    }
    const [action, waitlist, code, title, group, components] = values
    const step = remaining.get(code)
    requirePreview(step, 'Unexpected subject in the preview.')
    requirePreview(
      step.from ? /^TO CHANGE GROUP\s*\/\s*COMPONENT$/.test(action) : action === 'TO ADD',
      'Expected ' + (step.from ? 'a class change' : 'an addition') + ' for ' + code + ' in Preview.',
    )
    // The column describes availability if a seat disappears. Both modes use
    // the vacancy checks made on the selected group and classes before Add to Cart.
    requirePreview(
      !cells[1].querySelector('img, svg, input, select, button') &&
        (!waitlist || (!step.from && (waitlist === 'NO' || waitlist === 'YES'))),
      'Unexpected waitlist entry for ' + code + ' in Preview.',
    )
    requirePreview(
      title &&
        (!step.title || title === norm(step.title)) &&
        matches(step.choices[0], group, components.split(/\s+/)),
      'The pending requests differ from the saved changes. Check ' + code + ' in Preview.',
    )
    remaining.delete(code)
  }
  const form = table.closest('form')
  requirePreview(
    form && form.id === 'mainForm' && form.method === 'post' && form.action === destination,
    'Check the form destination.',
  )
  const confirm = button('Confirm', form)
  button('Modify', form)
  requirePreview(!sent.has(table) && !sent.has(confirm), 'Check the previous request in eStudent.')
  sent.add(table)
  sent.add(confirm)
  confirm.click()
}

/** Check registered rows separately from detecting a receipt. A reference alone
 * cannot distinguish a successful registration from a waitlisted addition. */
export function verifyLiveResult(term: string, subjects: Subject[]) {
  const page = status()
  if (page.entry !== 'liveReceipt' || page.term !== term || document.visibilityState !== 'visible')
    throw new Error('Check the semester and reference number in eStudent.')
  const columns = [
    'SUBJECT CODE',
    'SUBJECT TITLE',
    'CREDIT',
    'SUBJECT GROUP',
    'COMPONENT',
    'SUBJECT REGISTRATION TYPE',
  ]
  const tables = [...document.querySelectorAll('table')].filter((table) => {
    const header = table.rows[0]
    return (
      visible(table) &&
      header &&
      visible(header) &&
      header.cells.length === columns.length &&
      columns.every((name, i) => read(header.cells[i]).replace(/^CREDIT\(S\)$/, 'CREDIT') === name)
    )
  })
  if (tables.length !== 1) throw new Error('Check Registered Subject(s) on the receipt.')
  const rows = [...tables[0].rows].slice(1).filter(visible)
  for (const s of subjects) {
    const found = rows.filter((r) => r.cells[0] && read(r.cells[0]) === norm(s.code))
    const cells = found[0]?.cells
    if (
      found.length !== 1 ||
      !cells ||
      cells.length !== columns.length ||
      ![...cells].every(visible) ||
      !registeredType.test(read(cells[5])) ||
      !matches(s.choices[0], read(cells[3]), read(cells[4]).split(/[\s,;]+/))
    )
      throw new Error('Check ' + s.code + ' in Registered Subject(s) and the waitlist.')
  }
}
