// Import before sign-in, then run a mixed plan once on an isolated eStudent fixture.
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const path = resolve('dist')
const home = 'https://www38.polyu.edu.hk/eStudent/secure/home.jsf'
const reg = new URL('my-subject-registration/', home).href
const terms = reg + 'mock-subject-register-select-acad-year-sem.jsf'
const basic = reg + 'mock-subject-register-select-subject.jsf'
const plan = {
  name: 'My semester',
  term: '2026-27 Semester 2',
  finish: 'review',
  onUnavailable: 'pause',
  subjects: [
    {
      id: 'one',
      code: 'COMP1234',
      title: 'Programming Fundamentals',
      waitlist: false,
      from: { group: '221', components: ['LEC001', 'TUT001'], approval: true },
      choices: [{ group: '221', components: ['LEC001', 'TUT002'] }],
    },
    {
      id: 'two',
      code: 'BSE2345',
      title: 'Building Services',
      waitlist: false,
      choices: [{ group: '222', components: ['LEC002'] }],
    },
  ],
}
const body = (await readFile('tests/fixtures/mock.html', 'utf8')).replace(
  '<tbody></tbody>',
  '<tbody><tr id="registered"><td></td><td>COMP1234</td><td>3</td><td>221</td><td>LEC001, TUT001</td><td>Registered - Pre-assigned Need approval before dropping</td><td></td></tr></tbody>',
)
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  offline: true,
  viewport: { width: 370, height: 860 },
  args: [
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + path,
    '--load-extension=' + path,
  ],
})
try {
  ctx.setDefaultTimeout(7000)
  const urls = []
  let queue = false
  await ctx.route('**/*', (route) => {
    const r = route.request(),
      url = r.url()
    if (url.startsWith('chrome-extension:')) return route.continue()
    urls.push(url)
    if (!r.isNavigationRequest() || r.method() !== 'GET') return route.abort()
    if (url === home)
      return route.fulfill({
        contentType: 'text/html',
        body:
          '<div id="home-container"><a href="' +
          terms +
          '">Mock Subject Registration</a><a href="' +
          terms.replace('mock-', '') +
          '">Subject Registration</a></div>',
      })
    if (url === terms)
      return route.fulfill({
        contentType: 'text/html',
        body: queue
          ? '<p>You are in a queue</p>'
          : '<form>Academic Year / Semester: <select id="term"><option value="s1">2026/27 Semester 1</option><option value="s2">2026/27 Semester 2</option></select><input id="mainForm:nextButton" type="button" value="Go"></form>',
      })
    if (url === basic) return route.fulfill({ contentType: 'text/html', body })
    return route.abort()
  })
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  const panel = await ctx.newPage()
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const text = (name) => panel.getByText(name, { exact: true }).first().waitFor()
  const entry = await worker.evaluate(() => chrome.runtime.getManifest().side_panel.default_path)
  const welcome = new URL(entry, worker.url()).href
  await panel.goto(welcome)
  await panel.getByRole('heading', { name: /是否支持 lml 竞选校长/ }).waitFor()
  assert.equal(await panel.locator('#retry').isVisible(), false)
  await panel.locator('#no').click()
  await panel.locator('#retry').waitFor()
  assert.equal(panel.url(), welcome)
  assert.equal(await button('Import plan').count(), 0)
  await panel.reload()
  assert.equal(await panel.locator('#retry').isVisible(), false)
  await panel.locator('#yes').click()
  await panel.waitForURL(new URL('index.html', worker.url()).href)
  await button('Import plan').click()
  const dialog = panel.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles({
    name: 'plan.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(plan)),
  })
  await text('Review plan')
  await mkdir('work/launch', { recursive: true })
  const shot = (name) => panel.screenshot({ path: 'work/launch/' + name + '.png', fullPage: true })
  await shot('import')
  await dialog.getByRole('button', { name: 'Import plan', exact: true }).click()
  await text('My semester')
  await panel.reload()
  await text('My semester')
  assert.equal(await button('Run').count(), 0)
  const portal = await ctx.newPage()
  await portal.addInitScript(
    ({ basic }) => {
      const log = JSON.parse(sessionStorage.getItem('actions') ?? '[]')
      document.addEventListener(
        'click',
        (e) => {
          const item = e.target
          if (item.id === 'mainForm:nextButton') {
            const term = document.querySelector('#term').value
            log.push('Go ' + term)
            if (term === 's2') location.assign(basic)
          }
          if (item.id === 'mainForm:selectButton') {
            const code = document.getElementById('mainForm:selectCompSubjectGroup').closest('tr')
              .cells[1].textContent
            log.push('Cart ' + code)
            if (code === 'COMP1234') {
              e.stopImmediatePropagation()
              const row = document.getElementById('registered')
              row.cells[4].textContent = Array.from(
                document.querySelectorAll('#stage input:checked'),
                (el) => el.value,
              ).join(', ')
              row.cells[5].textContent = 'Change'
              window.searchPage()
            }
          }
          if (item.id === 'mainForm:confirmButton') {
            log.push(item.value)
            e.stopImmediatePropagation()
            item.value = 'Confirm'
            document.getElementById('stage').innerHTML = '<h2>Preview and Confirm</h2>'
          }
          sessionStorage.setItem('actions', JSON.stringify(log))
        },
        true,
      )
    },
    { basic },
  )
  await portal.goto(home)
  await portal.bringToFront()
  await text('Signed in')
  await button('Run').waitFor()
  const actions = await panel.locator('footer button').allInnerTexts()
  assert.deepEqual(
    actions.map((name) => name.trim()),
    ['Manual', 'Scheduled', 'Run'],
  )
  await panel.emulateMedia({ colorScheme: 'dark' })
  await shot('ready')
  assert.deepEqual(urls, [home])
  await button('Run').click()
  await panel.locator('main > .secondary').waitFor()
  assert.deepEqual(urls, [home, terms, basic], await panel.locator('main').innerText())
  assert.deepEqual(
    await portal.evaluate(() => JSON.parse(sessionStorage.getItem('actions'))),
    ['Go s2', 'Cart COMP1234', 'Cart BSE2345', 'Proceed to Preview'],
    await panel.locator('main').innerText(),
  )
  assert.match(
    await panel.locator('main').innerText(),
    /Preview ready\. Check your changes and confirm in eStudent\./,
  )
  assert.equal(await panel.locator('.log.done').count(), 2)
  await text('Preview ready')
  await text('Not submitted. Review and confirm in eStudent.')
  await shot('activity')
  await panel.reload()
  await button('Activity').click()
  await text('Preview ready')
  assert.equal(await panel.locator('.log.done').count(), 2)
  await panel.locator('main > .secondary').click()
  await text('Review in eStudent')
  assert.equal(await button('Run').count(), 0)
  queue = true
  await portal.goto(home)
  await text('Signed in')
  await button('Run').click()
  await text('Paused for review')
  await panel.reload()
  await button('Activity').click()
  await text('Paused for review')
  assert.equal(await panel.locator('.log.done').count(), 0)
  assert.deepEqual(urls, [home, terms, basic, home, terms])
  console.log(
    'PASS · import, persistence, one click from Home through semester, switch and add to preview, no final submission, queue stop',
  )
} finally {
  await ctx.close()
}
