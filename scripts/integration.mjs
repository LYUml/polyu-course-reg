// Run after npm run build. The host names are matched locally in an offline browser.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const extension = resolve(process.argv[2] ?? 'dist')
const fixture = await readFile('tests/fixtures/mock.html', 'utf8')
const root = 'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/'
const pages = {
  mock: root + 'mock-subject-register-select-subject.jsf',
  live: root + 'subject-register-select-subject.jsf',
}
const term = '2026-27 Semester 2'
const components = ['LEC001', 'TUT002']
const subject = {
  id: 's1',
  code: 'COMP1234',
  waitlist: false,
  choices: [
    { group: '2211', components },
    { group: '221', components },
  ],
}

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  offline: true,
  args: [
    '--disable-background-networking',
    '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + extension,
    '--load-extension=' + extension,
  ],
})
try {
  context.setDefaultTimeout(6000)
  const blocked = []
  await context.route('**/*', (route) => {
    const request = route.request()
    if (request.url().startsWith('chrome-extension://')) return route.continue()
    if (
      Object.values(pages).includes(request.url()) &&
      request.method() === 'GET' &&
      request.isNavigationRequest()
    )
      return route.fulfill({
        contentType: 'text/html',
        body: fixture,
        headers: { 'x-offline-fixture': 'yes' },
      })
    blocked.push(request.url())
    return route.abort()
  })
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'))
  const panel = await context.newPage()
  await panel.goto(new URL('index.html', worker.url()).href)
  const tab = await context.newPage()
  const errors = []
  tab.on('pageerror', (error) => errors.push(error.message))
  await tab.addInitScript(() => {
    window.clicks = []
    let start
    document.addEventListener(
      'click',
      (event) => {
        const { type, value } = event.target
        if (type === 'button' || type === 'checkbox' || type === 'submit') window.clicks.push(value)
        if (value === 'Search') start = performance.now()
      },
      true,
    )
    new MutationObserver(() => {
      if (start !== undefined && document.getElementById('mainForm:basicSearchTable')) {
        window.lookup = performance.now() - start
        start = undefined
      }
    }).observe(document, { childList: true, subtree: true })
  })

  let id
  const send = (message) =>
    panel.evaluate(
      async ({ id, message }) => {
        const start = performance.now()
        const result = await chrome.tabs.sendMessage(id, message, { frameId: 0 })
        return { result, ms: performance.now() - start }
      },
      { id, message },
    )
  const status = async () => (await send({ kind: 'status10' })).result
  async function load(mode) {
    const response = await tab.goto(pages[mode])
    assert.equal(response.headers()['x-offline-fixture'], 'yes')
    await tab.bringToFront()
    const current = await panel.evaluate(
      async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0],
    )
    assert.equal(current.url, pages[mode])
    id = current.id
    await panel.waitForFunction(async (id) => {
      try {
        return !!(await chrome.tabs.sendMessage(id, { kind: 'status10' }, { frameId: 0 }))
      } catch {
        return false
      }
    }, id)
    assert.deepEqual(await status(), { mode, entry: 'search', term })
  }
  const step = (mode, step, extra = {}) =>
    send({
      kind: 'planStep10',
      action: { mode, term, subject, step, busy: [], omit: [], ...extra },
    })
  const clicks = () => tab.evaluate(() => window.clicks)

  await load('mock')
  await tab.evaluate(() =>
    document.body.insertAdjacentHTML('afterbegin', '<p role="alert">You are in a queue</p>'),
  )
  assert.equal((await status()).entry, 'queue')
  assert.equal((await step('mock', 'search')).result.state, 'stop')
  await tab.locator('[role="alert"]').evaluate((el) => el.remove())
  assert.equal((await step('live', 'search')).result.state, 'stop')
  assert.equal((await step('mock', 'search', { term: '2026-27 Semester 1' })).result.state, 'stop')
  assert.deepEqual(await clicks(), [])
  // The portal can return a gate after a request is already in flight.
  assert.equal((await step('mock', 'search')).result.state, 'wait')
  await tab.evaluate(() => document.body.insertAdjacentHTML('afterbegin', '<p>You are now in line</p>'))
  await tab.locator('[id="mainForm:basicSearchTable"]').waitFor()
  assert.equal((await step('mock', 'open')).result.state, 'stop')
  assert.deepEqual(await clicks(), ['Search'])

  // Keep a previous miss visible while the next query is pending.
  await load('mock')
  await tab.evaluate(() => {
    const old = document.createElement('div')
    old.id = 'old-feedback'
    old.textContent = 'No record found.'
    document.body.prepend(old)
  })
  await step('mock', 'search')
  await tab.locator('[id="mainForm:basicSearchTable"]').waitFor()
  assert.equal((await step('mock', 'open')).result.state, 'missing')
  await tab.locator('#old-feedback').evaluate((el) => el.remove())
  assert.equal((await step('mock', 'open')).result.group, '221')
  assert.deepEqual(await clicks(), ['Search', '+'])

  // Mock redraws Preview in place and reuses the same button ID for final confirmation.
  // Deliberately leave the component form visible to exercise a stale pick request.
  assert.equal((await status()).entry, 'components')
  await tab.evaluate(() => {
    const form = document.getElementById('mainForm')
    form.addEventListener('submit', (event) => {
      event.preventDefault()
      document.body.dataset.unsafe = 'true'
    })
    const confirm = document.getElementById('mainForm:confirmButton')
    confirm.type = 'submit'
    confirm.value = 'Confirm'
    confirm.insertAdjacentHTML(
      'beforebegin',
      '<input type="submit" id="mainForm:modifyButton" value=" Modify">',
    )
    form.insertAdjacentHTML(
      'afterbegin',
      '<h2>2. Preview and Confirm Subject(s)</h2><p>The registration process is NOT YET COMPLETED!</p>',
    )
  })
  assert.equal(tab.url(), pages.mock)
  assert.equal((await status()).entry, 'preview')
  assert.equal((await step('mock', 'pick', { group: '221', waitlistOffered: true })).result.state, 'stop')
  assert.deepEqual(await clicks(), ['Search', '+'])
  assert.equal(await tab.locator('body').getAttribute('data-unsafe'), null)
  assert.equal(await tab.locator('[id="mainForm:selectedSubjectTable"] tbody tr').count(), 0)

  const timings = { search: [], open: [], pick: [], verify: [], syntheticLookup: [] }
  async function exercise(mode) {
    await load(mode)
    const search = await step(mode, 'search')
    assert.equal(search.result.state, 'wait', search.result.message)
    await tab.locator('[id="mainForm:basicSearchTable"]').waitFor()
    const open = await step(mode, 'open')
    assert.equal(open.result.state, 'wait', open.result.message)
    const { group, waitlistOffered } = open.result
    assert.equal(group, '221')
    assert.equal((await status()).entry, 'components')
    const { data } = (await send({ kind: 'capture' })).result
    assert.equal(data.code, subject.code)
    assert.equal(data.group, group)
    assert.deepEqual(
      data.items.map((x) => x.code),
      ['LEC001', 'TUT001', 'TUT002'],
    )
    const pick = await step(mode, 'pick', { group, waitlistOffered })
    const rows = tab.locator('[id="mainForm:selectedSubjectTable"] tbody tr')
    const expected = ['Search', '+', ...components]
    if (mode === 'mock') {
      assert.equal(pick.result.state, 'wait', pick.result.message)
      assert.deepEqual(pick.result.selected, components)
      const verify = await step(mode, 'verify', { group, selected: pick.result.selected })
      assert.equal(verify.result.state, 'done', verify.result.message)
      assert.equal(await rows.count(), 1)
      assert.equal(
        (await step(mode, 'verify', { group: '2211', selected: components })).result.state,
        'stop',
      )
      assert.equal((await step(mode, 'search')).result.state, 'skip')
      assert.deepEqual(await clicks(), [...expected, 'Add to Cart'])
      for (const [key, item] of Object.entries({ search, open, pick, verify })) timings[key].push(item.ms)
      timings.syntheticLookup.push(await tab.evaluate(() => window.lookup))
    } else {
      assert.equal(pick.result.state, 'done', pick.result.message)
      assert.equal(await rows.count(), 0)
      assert.deepEqual(await clicks(), expected)
      assert.deepEqual(
        await tab.locator('input:checked').evaluateAll((boxes) => boxes.map((box) => box.value)),
        components,
      )
    }
    assert.equal(await tab.locator('body').getAttribute('data-unsafe'), null)
  }
  for (let i = 0; i < 7; i++) await exercise('mock')
  await exercise('live')
  assert.deepEqual(errors, [])
  assert.deepEqual(blocked, [])
  console.log(
    'PASS · Offline extension messaging, queue stop, preview guard, mode and term guards, ranked group, capture, mock cart and live fill only.',
  )
  console.log(
    '7 synthetic mock runs in ms. Step times include local messaging and DOM work. Lookup is a separate fixture timer.',
  )
  for (const [name, values] of Object.entries(timings)) {
    values.sort((a, b) => a - b)
    console.log(name, 'median', values[3].toFixed(2), 'max', values.at(-1).toFixed(2))
  }
} finally {
  await context.close()
}
