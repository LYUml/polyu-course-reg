// Old extension scripts can still load automatically after an unpacked build is updated.
// Test the real panel and its on-demand injection against two offline page replacements.
import assert from 'node:assert/strict'
import { cp, mkdtempDisposable, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const mock =
  'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf'
const fixture = await readFile('tests/fixtures/mock.html', 'utf8')
const plan = {
  name: 'Postback',
  finish: 'cart',
  term: '2026-27 Semester 2',
  subjects: [
    {
      id: 'change',
      code: 'COMP1234',
      from: { group: '221', components: ['LEC001', 'TUT001'], approval: true },
      choices: [{ group: '221', components: ['LEC001', 'TUT002'] }],
      waitlist: false,
    },
  ],
}

// Keep the installed content.js intact for chrome.scripting.executeScript.
await using tmp = await mkdtempDisposable(resolve(tmpdir(), 'course-reg-postback-'))
const dir = tmp.path
await cp(resolve(process.argv[2] ?? 'dist'), dir, { recursive: true })
const manifest = JSON.parse(await readFile(resolve(dir, 'manifest.json'), 'utf8'))
manifest.content_scripts[0].js = ['legacy.js']
await writeFile(resolve(dir, 'manifest.json'), JSON.stringify(manifest))
await writeFile(
  resolve(dir, 'legacy.js'),
  `
  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (m.kind === 'status') reply({mode:'mock',term:'2026-27 Semester 2'})
  })
  chrome.runtime.sendMessage({kind:'updated'}).catch(() => {})
`,
)

const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  offline: true,
  args: [
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + dir,
    '--load-extension=' + dir,
  ],
})
try {
  ctx.setDefaultTimeout(8000)
  let documents = 0
  await ctx.route('**/*', (route) => {
    const r = route.request()
    if (r.url().startsWith('chrome-extension:')) return route.continue()
    if (r.url() !== mock || !r.isNavigationRequest() || r.method() !== 'GET') return route.abort()
    documents++
    return route.fulfill({ contentType: 'text/html', body: fixture })
  })
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  await worker.evaluate((p) => chrome.storage.local.set({ plans: [p], index: 0 }), plan)
  const panel = await ctx.newPage()
  await panel.goto(new URL('index.html', worker.url()).href)
  const portal = await ctx.newPage()
  await portal.addInitScript(() => {
    const clicks = JSON.parse(sessionStorage.getItem('clicks') ?? '[]')
    document.addEventListener('DOMContentLoaded', () => {
      const field = (id) => document.getElementById('mainForm:' + id)
      const row = field('selectedSubjectTable').tBodies[0].insertRow()
      const changed = sessionStorage.getItem('selection')
      for (const value of [
        '',
        'COMP1234',
        '3',
        '221',
        changed || 'LEC001, TUT001',
        changed ? 'Change' : 'Registered - Pre-assigned Need approval before dropping',
        'Yes',
      ])
        row.insertCell().textContent = value
      row.cells[0].innerHTML = '<input type="button" value="Drop">'
      if (changed) return
      if (clicks.length) window.componentsPage('COMP1234', '41')
      else {
        field('basicSearchSubjectCode').value = 'COMP1234'
        field('basicSearchButton').onclick()
      }
    })
    document.addEventListener(
      'click',
      (e) => {
        const input = e.target
        if (!(input instanceof HTMLInputElement)) return
        clicks.push(input.value)
        sessionStorage.setItem('clicks', JSON.stringify(clicks))
        if (input.type === 'checkbox') return
        e.stopImmediatePropagation()
        if (input.value === 'Add to Cart') {
          const selected = Array.from(document.querySelectorAll('#stage input:checked'), (box) => box.value)
          sessionStorage.setItem('selection', selected.join(', '))
        }
        if (input.value === '+' || input.value === 'Add to Cart') location.reload()
      },
      true,
    )
  })
  await portal.goto(mock)
  await portal.bringToFront()
  await portal.getByText('Programming Fundamentals', { exact: true }).waitFor()
  await panel.getByRole('button', { name: 'Run', exact: true }).click()
  await panel.locator('main > .secondary').waitFor()
  assert.equal(await panel.locator('.log.done').count(), 1, await panel.locator('main').innerText())
  assert.equal(documents, 3)
  assert.deepEqual(await portal.evaluate(() => JSON.parse(sessionStorage.getItem('clicks'))), [
    '+',
    'LEC001',
    'TUT002',
    'Add to Cart',
  ])
  const cart = portal.locator('[id="mainForm:selectedSubjectTable"] tbody tr')
  assert.equal(await cart.count(), 1)
  assert.match(await cart.innerText(), /COMP1234\s+3\s+221\s+LEC001, TUT002\s+Change/)
  console.log(
    'PASS · one class change through two document reloads with a legacy content script, no repeat, drop or confirmation',
  )
} finally {
  await ctx.close()
}
