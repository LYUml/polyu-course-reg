import { validate } from './plan'
import { status } from './site'

const home = '/eStudent/secure/home.jsf'
const paths = {
  mock: '/eStudent/secure/my-subject-registration/mock-subject-register-select-acad-year-sem.jsf',
  live: '/eStudent/secure/my-subject-registration/subject-register-select-acad-year-sem.jsf',
}
const text = (s: string) => s.trim().replace(/\s+/g, ' ')
const label = (s: string) => text(s).replace('/', '-').toUpperCase()
const academicTerm = /\b\d{4}[/-]\d\d (?:SEMESTER [12]|SUMMER TERM)\b/i

function visible(el: HTMLElement) {
  if (el.closest('[hidden], [aria-hidden="true"]')) return false
  // Closed native select menus have no layout boxes for individual options.
  if (el.checkVisibility && !(el instanceof HTMLOptionElement))
    return el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
  for (let p: HTMLElement | null = el; p; p = p.parentElement) {
    const style = getComputedStyle(p)
    if (style.display === 'none' || /hidden|collapse/.test(style.visibility) || style.opacity === '0')
      return false
  }
  return true
}
function enabled(el: HTMLElement) {
  return (
    visible(el) && !el.closest('[disabled], [aria-disabled="true"], [inert]') && !el.matches(':disabled')
  )
}
function localPath(url: string, expected: string) {
  const target = new URL(url, document.baseURI)
  return (
    target.origin === location.origin &&
    target.pathname === expected &&
    !target.search &&
    !target.hash &&
    !target.username &&
    !target.password
  )
}
function sameTab(target: string) {
  return (target || document.querySelector('base')?.target || '_self').toLowerCase() === '_self'
}

function shownText(region: HTMLElement) {
  if (region.innerText != null) return text(region.innerText)
  // Text-only documents lack innerText. Keep adjacent cells separated and ignore hidden templates.
  const nodes = document.createTreeWalker(region, NodeFilter.SHOW_TEXT)
  const parts = []
  for (let node = nodes.nextNode(); node; node = nodes.nextNode())
    if (node.parentElement && visible(node.parentElement)) parts.push(node.nodeValue)
  return text(parts.join(' '))
}

function selectTerm(go: HTMLInputElement | HTMLButtonElement, term: string) {
  const selectors = [...document.querySelectorAll('select')].filter(
    (s) => visible(s) && [...s.options].some((o) => academicTerm.test(text(o.label))),
  )
  if (!selectors.length) {
    const region = go.form ?? document.body
    const rendered = shownText(region)
    const terms = rendered.match(new RegExp(academicTerm, 'gi')) ?? []
    const value = rendered.match(
      /academic year\s*\/\s*semester\s*:?\s*(\d{4}[/-]\d\d (?:semester [12]|summer term))\b/i,
    )
    if (region.querySelector('select') || terms.length !== 1 || !value || label(value[1]) !== label(term))
      throw new Error('Check the academic term in eStudent before continuing.')
    return
  }
  const select = selectors[0]
  if (selectors.length !== 1 || !enabled(select) || select.multiple || select.form !== go.form)
    throw new Error('Choose the academic term manually in eStudent.')
  const options = [...select.options]
  const matches = options.filter((o) => label(o.label) === label(term))
  const choice = matches[0]
  if (
    matches.length !== 1 ||
    !enabled(choice) ||
    options.some((o) => o !== choice && o.value === choice.value)
  )
    throw new Error('No unique available option for ' + term + '. Check the plan term.')
  select.selectedIndex = choice.index
  if (select.selectedOptions[0] !== choice || label(choice.label) !== label(term))
    throw new Error('The selected term changed. Check eStudent.')
}

function follow(name: string, path: string) {
  const links = [...document.links].filter(
    (a): a is HTMLAnchorElement =>
      a instanceof HTMLAnchorElement &&
      visible(a) &&
      text(a.innerText ?? a.textContent ?? '') === name &&
      localPath(a.href, path),
  )
  const link = links[0]
  if (links.length !== 1 || !enabled(link) || link.hasAttribute('download') || !sameTab(link.target))
    throw new Error('Open ' + name + ' in this tab to continue.')
  link.click()
}

/** Advance exactly one visible step. Never invent a destination or retry a click. */
export function advanceEntry(expected: 'home' | 'semester', mode: 'mock' | 'live', term: string): void {
  if (
    location.origin !== 'https://www38.polyu.edu.hk' ||
    document.visibilityState !== 'visible' ||
    (mode !== 'mock' && mode !== 'live') ||
    (expected !== 'home' && expected !== 'semester') ||
    !term ||
    validate({ name: 'Entry', term, subjects: [] }).length
  )
    throw new Error('Check the active eStudent tab and plan term.')
  const page = status()
  if (expected === 'home') {
    if (!page.checklist && (page.entry !== 'home' || location.pathname !== home))
      throw new Error('Open eStudent Home or Personal Checklist.')
    const name = mode === 'mock' ? 'Mock Subject Registration' : 'Subject Registration'
    return follow(name, paths[mode])
  }
  if (page.entry !== expected || location.pathname !== paths[mode] || page.mode !== mode)
    throw new Error('Check the registration mode and semester in eStudent.')
  const buttons = document.querySelectorAll('[id="mainForm:nextButton"]')
  const go = buttons[0]
  if (
    buttons.length !== 1 ||
    !(go instanceof HTMLInputElement || go instanceof HTMLButtonElement) ||
    !['submit', 'button'].includes(go.type) ||
    !enabled(go) ||
    text(
      go instanceof HTMLInputElement ? go.value : (go.innerText ?? go.textContent ?? ''),
    ).toUpperCase() !== 'GO' ||
    !sameTab(go.formTarget || go.form?.target || '') ||
    !localPath(go.getAttribute('formaction') || go.form?.action || location.href, paths[mode])
  )
    throw new Error('Check the Go button on the semester page.')
  selectTerm(go, term)
  go.click()
}
