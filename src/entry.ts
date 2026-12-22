export type Entry =
  'queue' | 'login' | 'expired' | 'closed' | 'semester' | 'search' | 'preview' | 'home' | 'other'

// Only classify the current page. No navigation, refresh, or attempt to keep sessions alive.
const queue = [
  /\byou(?: are|'re| have been placed) (?:(?:now|currently) )?(?:in (?:a |the )?(?:virtual )?(?:queue|waiting room)|in line|queuing|queueing)\b/i,
  /\b(?:your (?:current )?(?:position in (?:the )?(?:queue|line)|queue (?:number|position))|(?:people|users|visitors|students) (?:in (?:the )?(?:queue|line) )?(?:ahead of|in front of) you)\s*(?:is\b|[:#\d])/i,
  /\b(?:please wait (?:in (?:the )?(?:queue|waiting room)|for your turn)|virtual waiting room|waiting in (?:the )?queue)\b/i,
  /(?:正在排[隊队]|排[隊队]中|[輪轮]候中|(?:排[隊队]|[輪轮]候)(?:位置|[號号][碼码])|前面(?:尚|還|还)?有\s*\d+\s*人)/,
]
const expired = [
  /\b(?:session|login) (?:has |is )?(?:expired|timed out)\b|\byou(?: have|'ve) been (?:logged|signed) out\b/i,
  /^session time[ -]?out(?:$|[. !]*please (?:log|sign) in)/i,
  /(?:登入|登[錄录]|[會会][話话]|[連连]線|工作階段)(?:時間|时间)?已?(?:失效|[過过]期|[逾超][時时])|[請请]重新登[入錄录]/,
]
const closed = [
  /\b(?:this|the) function is (?:currently )?(?:not (?:yet )?available|unavailable)\b/i,
  /not yet reach(?:ed)? your earliest commencing time assigned/i,
  /\b(?:subject )?registration(?: (?:period|window|time|function))? (?:is |has )?(?:currently )?(?:not (?:yet )?(?:open|available|started|commenced)|closed|ended|over)\b/i,
  /\b(?:you (?:are|can) (?:not yet|only) (?:allowed to )?(?:access (?:the )?subject registration|register (?:for )?subjects)|your (?:assigned )?registration (?:start )?time has not (?:yet )?(?:arrived|come))\b/i,
  /(?:[選选][課课]|[註注][冊册]|此功能)(?:時段|时间|時間)?(?:尚未|未到|未[開开]放|已[結结]束|[暫暂]未[開开]放|[暫暂]不可用)/,
]

function visible(el: Element | null): boolean {
  if (!el || el.closest('[hidden], [aria-hidden="true"]')) return false
  if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true })
  // Detached test documents may have no layout engine.
  const view = el.ownerDocument.defaultView
  for (let p: Element | null = el; p; p = p.parentElement) {
    const css = view?.getComputedStyle(p) ?? (p as HTMLElement).style
    if (css?.display === 'none' || css?.visibility === 'hidden') return false
  }
  return true
}

const ignored = 'nav, footer, .notice-list, #notice-list, [role="navigation"], [aria-hidden="true"]'
function filteredText(body: HTMLElement): string {
  const walker = body.ownerDocument.createTreeWalker(body, 4 /* SHOW_TEXT */)
  const chunks: string[] = []
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement
    const text = node.nodeValue?.trim()
    if (text && el && !el.closest(ignored + ', script, style, noscript, template') && visible(el))
      chunks.push(text)
  }
  return chunks.join(' ')
}

function classify(doc: Document, raw: string): Entry {
  const text = raw.replace(/\s+/g, ' ').replace(/’/g, "'").trim()
  const has = (id: string) => visible(doc.getElementById(id))
  const shown = (selector: string) => Array.from(doc.querySelectorAll(selector)).some(visible)

  // A modal gate can leave the previous form in the DOM.
  if (expired.some((re) => re.test(text))) return 'expired'
  if (queue.some((re) => re.test(text))) return 'queue'
  if (closed.some((re) => re.test(text))) return 'closed'
  if (
    shown('input[type="password"]') ||
    (/\bAccount Login\b/i.test(text) && shown('button, input[type="submit"], input[type="button"]')) ||
    /(?:sign in|log in|login) (?:using|with|to) (?:your )?(?:netid|polyu|estudent)|[請请]登[入錄录]/i.test(
      text,
    )
  )
    return 'login'
  // eStudent keeps the selection URL and reuses confirmButton for two different actions.
  // A visible final confirmation takes priority over any stale search or component controls.
  const confirm = doc.getElementById('mainForm:confirmButton')
  const action = confirm?.tagName === 'INPUT' ? (confirm as HTMLInputElement).value : confirm?.textContent
  if (visible(confirm) && action?.trim().toLowerCase() === 'confirm') return 'preview'
  if (has('mainForm:basicSearchSubjectCode')) return 'search'
  if (has('mainForm:nextButton') && /academic year\s*\/\s*semester|[學学]年\s*\/\s*[學学]期/i.test(text))
    return 'semester'
  if (
    !has('mainForm:confirmButton') &&
    /preview (?:and|&) confirm|confirm (?:your )?subject (?:registration|selection)|subject registration (?:preview|confirmation)|[確确][認认][選选][課课]/i.test(
      text,
    )
  )
    return 'preview'
  if (
    shown('#home-container, .home-container') ||
    /\/secure\/home\.jsf$/i.test(doc.location?.pathname ?? '')
  )
    return 'home'
  return 'other'
}

export function detectEntry(doc: Document, rendered = doc.body?.innerText): Entry {
  if (!doc.body) return 'other'
  // Native innerText excludes hidden JSF templates and scripts in a single read.
  // Walk individual nodes only when a notice or menu could mimic a gate, or
  // when the document has no native rendering (e.g. in a test environment).
  if (rendered != null) {
    const state = classify(doc, rendered)
    if (state === 'search' || state === 'home' || state === 'other' || !doc.body.querySelector(ignored))
      return state
  }
  return classify(doc, filteredText(doc.body))
}
