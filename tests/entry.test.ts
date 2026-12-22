// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { detectEntry } from '../src/entry'

const field = '<input id="mainForm:basicSearchSubjectCode">'
const cart = '<button id="mainForm:confirmButton">Proceed to Preview</button>'
const go = '<button id="mainForm:nextButton">Go</button>'

function classify(html: string) {
  document.body.innerHTML = html
  return detectEntry(document)
}

describe('registration entry', () => {
  it.each([
    ['queue', 'You are now in line.'],
    ['queue', 'Your position in the queue: <strong>1,042</strong>'],
    ['queue', 'Number of users in queue ahead of you: 17'],
    ['queue', 'You’re in a virtual waiting room'],
    ['queue', '排隊中，請勿重新載入網頁'],
    ['queue', '您前面还有 14 人'],
    ['closed', 'Not yet reach your earliest commencing time assigned.'],
    ['closed', 'This function is not available.'],
    ['closed', 'Subject registration is not yet open.'],
    ['closed', '選課尚未開放'],
    ['expired', 'Your session has <strong>expired</strong>.'],
    ['expired', 'Session timeout. Please log in again.'],
    ['expired', '登入已逾時'],
    ['login', '<form><input type="password"></form>'],
    ['login', '<button>Sign in with your NetID</button>'],
    ['login', '<span>Account Login</span><button>login</button>'],
  ])('prioritizes %s over a stale form for %s', (state, message) => {
    expect(classify('<div role="alert">' + message + '</div>' + field)).toBe(state)
  })

  it('does not treat an ordinary course waitlist as an admission queue', () => {
    const text = 'Existing Subject(s) on My Waitlist. 0(W=3). Please confirm your subject selection.'
    expect(classify(field + text + cart)).toBe('search')
    expect(classify(text + cart)).toBe('other')
  })

  it('uses the semester label together with the Go button', () => {
    expect(classify('Academic Year / Semester: 2026-27 Semester 2' + go)).toBe('semester')
    expect(classify(go)).toBe('other')
  })

  it('ignores hidden templates, scripts, CSS and non-page notices', () => {
    expect(
      classify(`
      <style>.d-none { display: none }</style>
      <div class="d-none"><div>Session expired</div></div>
      <nav>You are in line</nav>
      <div class="notice-list">Subject registration is closed</div>
      <div aria-hidden="true"><input type="password"></div>
      <div hidden>${field}</div>
      <div style="visibility:hidden">The function is not available</div>
      <script>const notice = 'You are in queue'</script>
      <div id="home-container">My Subject Registration</div>
    `),
    ).toBe('home')
  })

  it('does not mistake help text or a timeout warning for a blocker', () => {
    expect(
      classify(
        field + 'Your session will expire in 10 minutes. Session timeout: 15 minutes. Queue status.',
      ),
    ).toBe('search')
  })

  it('uses native rendered text and rechecks gate wording outside news', () => {
    const page = document.implementation.createHTMLDocument('eStudent')
    page.body.innerHTML = '<div class="notice-list">You are in line</div>' + field
    let rendered = 'You are in line'
    Object.defineProperty(page.body, 'innerText', { get: () => rendered })
    expect(detectEntry(page)).toBe('search')
    page.body.innerHTML = field + '<p>You are in line</p>'
    expect(detectEntry(page)).toBe('queue')
    rendered = 'Search and Select Subject(s)'
    expect(detectEntry(page)).toBe('search')
  })

  it('treats only a confirmation page as a preview', () => {
    expect(classify('<h1>Preview and Confirm</h1>')).toBe('preview')
    expect(classify('<h1>Preview Timetable</h1>')).toBe('other')
    expect(classify('<h1>Confirm Subject Registration</h1>' + cart)).toBe('other')
  })

  it('distinguishes the reused eStudent button even with a stale search field', () => {
    const steps = '<div>2. Preview and Confirm Subject(s)</div>'
    const final = '<input type="submit" id="mainForm:confirmButton" value=" Confirm ">'
    const modify = '<input type="submit" id="mainForm:modifyButton" value=" Modify">'
    expect(classify(steps + field + cart)).toBe('search')
    expect(classify(steps + field + final + modify)).toBe('preview')
    expect(classify(steps + final + modify + 'You are in a queue')).toBe('queue')
    expect(classify(steps + field + '<div hidden>' + final + '</div>')).toBe('search')
  })

  it('can observe a gate disappearing without disturbing the page', () => {
    document.body.innerHTML = '<p>You are in a queue</p>' + field
    const html = document.body.innerHTML
    expect(detectEntry(document)).toBe('queue')
    expect(document.body.innerHTML).toBe(html)
    document.body.querySelector('p')!.remove()
    expect(detectEntry(document)).toBe('search')
  })
})
