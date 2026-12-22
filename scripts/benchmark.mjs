// Run identical local fixtures against one or more unpacked builds. No portal traffic.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const mock =
  'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf'
const fixture = await readFile('tests/fixtures/mock.html', 'utf8')
const plan = {
  name: 'Timing test',
  term: '2026-27 Semester 2',
  subjects: [
    {
      id: 'test',
      code: 'COMP1234',
      waitlist: false,
      choices: [{ group: '221', components: ['LEC001', 'TUT002'] }],
    },
  ],
}
async function benchmark(folder) {
  const dist = resolve(folder)
  const { version } = JSON.parse(await readFile(resolve(dist, 'manifest.json'), 'utf8'))
  const [major, minor] = version.split('.').map(Number)
  const atLeast = (featureMinor) => major > 0 || minor >= featureMinor
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium',
    headless: true,
    offline: true,
    viewport: { width: 370, height: 780 },
    args: [
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--disable-extensions-except=' + dist,
      '--load-extension=' + dist,
    ],
  })
  try {
    ctx.setDefaultTimeout(7000)
    await ctx.route('**/*', (route) => {
      const r = route.request()
      if (r.url().startsWith('chrome-extension:')) return route.continue()
      if (r.url() === mock && r.method() === 'GET' && r.isNavigationRequest())
        return route.fulfill({ contentType: 'text/html', body: fixture })
      return route.abort()
    })
    const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
    await worker.evaluate(
      (p) => chrome.storage.local.set({ plans: [p], index: 0 }),
      atLeast(6) ? { ...plan, finish: 'cart' } : plan,
    )
    const panel = await ctx.newPage()
    await panel.goto(new URL('index.html', worker.url()).href)
    const site = await ctx.newPage()
    await site.goto(mock)
    await site.bringToFront()
    const button = panel.getByRole('button', { name: /^(Run|Run plan|Prepare Mock cart)$/ })
    const logs = []
    for (const visible of [false, true]) {
      const times = []
      const searches = []
      for (let i = 0; i < 10; i++) {
        await site.evaluate((visible) => {
          document.getElementById('mainForm:selectedSubjectTable').tBodies[0].replaceChildren()
          window.searchPage()
          const field = document.getElementById('mainForm:basicSearchSubjectCode')
          const submit = document.getElementById('mainForm:basicSearchButton')
          if (visible) {
            field.value = 'COMP'
            submit.click()
          }
          window.searches = 0
          submit.addEventListener('click', () => window.searches++)
        }, visible)
        if (visible) await site.getByText('Programming Fundamentals', { exact: true }).waitFor()
        await button.click()
        const entry = panel.locator('.log.done small')
        await entry.waitFor()
        const result = await site.evaluate(() => ({
          row: document.getElementById('mainForm:selectedSubjectTable').tBodies[0].innerText,
          searches: window.searches,
          unsafe: document.body.dataset.unsafe,
        }))
        assert.match(result.row, /COMP1234\s+3\s+221\s+LEC001, TUT002/)
        assert.equal(result.unsafe, undefined)
        if (i) {
          times.push(Number((await entry.innerText()).match(/\d+/)[0]))
          searches.push(result.searches)
        }
        await panel.locator('main > .secondary').click()
      }
      times.sort((a, b) => a - b)
      assert.equal(new Set(searches).size, 1)
      if (atLeast(5)) assert.equal(searches[0], visible ? 0 : 1)
      logs.push({
        version,
        visible,
        iterations: times.length,
        searches: searches[0],
        medianMs: times[4],
        minMs: times[0],
        maxMs: times.at(-1),
      })
    }
    return logs
  } finally {
    await ctx.close()
  }
}
const output = []
for (const path of process.argv.length > 2 ? process.argv.slice(2) : ['dist'])
  output.push(...(await benchmark(path)))
console.table(output)
