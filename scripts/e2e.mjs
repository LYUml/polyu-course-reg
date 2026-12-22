import { chromium } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const dist = resolve('dist')
const ctx = await chromium.launchPersistentContext('', {
  headless: true,
  channel: 'chromium',
  offline: true,
  viewport: { width: 370, height: 780 },
  args: [
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + dist,
    '--load-extension=' + dist,
  ],
})
const mock =
  'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf'
const live = mock.replace('mock-', '')
const checklist = new URL('personal-checklist.jsf', mock).href
const html = await readFile('tests/fixtures/mock.html', 'utf8')
await mkdir('work', { recursive: true })
const errors = []
ctx.setDefaultTimeout(4500)
const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
const p = await ctx.newPage()
p.on('pageerror', (e) => errors.push(e.message))
const btn = (name) => p.getByRole('button', { name, exact: true })
const radio = (name) => p.getByRole('radio', { name, exact: true })
const finder = p.getByRole('textbox', { name: 'Find subject', exact: true })
const course = (code) => p.locator('.course .details').filter({ hasText: code })
const subjects = () =>
  p.evaluate(async () => {
    const { index, plans } = await chrome.storage.local.get(['plans', 'index'])
    return plans[index].subjects
  })
async function assertNoSearchActions() {
  assert.equal(await btn('Run').count(), 0)
  assert.equal(await finder.count(), 0)
  assert.equal(await p.locator('footer').count(), 0)
}
const shot = (name) => p.screenshot({ path: 'work/' + name + '.png', fullPage: true })
const wait = (text) => p.getByText(text, { exact: true }).first().waitFor()
try {
  await ctx.route('**/*', (r) => {
    const url = r.request().url()
    if (url.startsWith('chrome-extension:')) return r.continue()
    if (url === checklist)
      return r.fulfill({
        contentType: 'text/html',
        body: `<select><option>2026/27 Semester 2</option></select>
      <table id="mainForm:personalChecklistTable">
      <tr><td>Adjustment</td><td>01-Aug-2031 08:00 to 02-Aug-2031 10:00</td></tr>
      <tr><td>Subject Registration - Ug Programmes</td><td>05-Jan-2032 09:30 to 10-Jan-2032 23:59</td></tr></table>`,
      })
    if (url === mock || url === live) return r.fulfill({ contentType: 'text/html', body: html })
    errors.push('Blocked ' + url)
    return r.abort()
  })
  await p.goto(new URL('index.html', worker.url()).href)
  await wait('Choose your first subject')
  await btn('Manage plan').click()
  await p.getByLabel('Academic term').selectOption('2026-27 Semester 2')
  await p.getByLabel('After all steps match').selectOption('cart')
  await btn('Save changes').click()
  await btn('Start reminder').click()
  await p.locator('input[type=datetime-local]').fill('2032-01-01T10:00')
  await btn('Set reminder').click()
  await p.waitForFunction(async () => (await chrome.alarms.getAll()).length === 2)
  const t = await ctx.newPage()
  await t.goto(checklist)
  await t.bringToFront()
  await btn('Start reminder').click()
  await btn('Use Checklist time').click()
  await p.getByText(/^From Personal Checklist/).waitFor()
  assert.equal(await p.locator('input[type=datetime-local]').inputValue(), '2032-01-05T09:30')
  await btn('Set reminder').click()
  await p.waitForFunction(
    async () => (await chrome.storage.local.get('startAt')).startAt === Date.parse('2032-01-05T01:30Z'),
  )
  await btn('Start reminder').click()
  await btn('Clear reminder').click()
  await p.waitForFunction(async () => (await chrome.alarms.getAll()).length === 0)
  await t.goto(mock)
  await t.bringToFront()
  await wait('Basic search ready')
  await shot('empty')

  // Start with a manual prefix search in the portal, then reopen the panel on existing results.
  const cartRows = t.locator('[id="mainForm:selectedSubjectTable"] tbody tr')
  await t.evaluate(() => {
    window.fixtureQueries = []
    document.addEventListener(
      'click',
      (event) => {
        if (event.target.id === 'mainForm:basicSearchButton')
          window.fixtureQueries.push(document.getElementById('mainForm:basicSearchSubjectCode').value)
      },
      true,
    )
  })
  const queries = () => t.evaluate(() => window.fixtureQueries)
  await t.locator('[id="mainForm:basicSearchSubjectCode"]').fill('COMP')
  await t.getByRole('button', { name: 'Search', exact: true }).click()
  await t.getByText('Computer Networks', { exact: true }).waitFor()
  await p.reload()
  await wait('Programming Fundamentals')
  await wait('Computer Networks')
  assert.equal(await btn('COMP1234 group 2211').isDisabled(), true)
  await finder.fill('networks')
  await wait('Computer Networks')
  assert.equal(await btn('COMP1234 group 221').count(), 0)
  assert.equal(await btn('COMP2345 group 321').isEnabled(), true)
  await btn('Clear search').click()
  await btn('COMP1234 group 221').waitFor()
  assert.deepEqual(await queries(), ['COMP'])

  // Typing a new code triggers a single debounced Mock lookup, without pressing Search.
  await finder.fill('XYZ9999')
  await t.getByText('No record found').waitFor()
  await p.getByText(/No results|No matching groups/).waitFor()
  assert.equal(await p.locator('.offering').count(), 0)
  assert.equal(await btn('Save to plan').count(), 0)
  assert.deepEqual(await subjects(), [])
  await finder.fill('COMP')
  await finder.fill('comp1234')
  await btn('COMP1234 group 221').waitFor()
  assert.deepEqual(await queries(), ['COMP', 'XYZ9999', 'COMP1234'])
  // Editing a complete code back to a prefix must broaden the portal search.
  // The old COMP1234 row by itself is not the entire result set.
  await finder.fill('COMP')
  await btn('COMP2345 group 321').waitFor()
  assert.deepEqual(await queries(), ['COMP', 'XYZ9999', 'COMP1234', 'COMP'])
  await btn('COMP1234 group 221').click()
  await wait('Choose one tutorial to continue.')
  assert.equal(await radio('LEC001').isChecked(), true)
  assert.equal(await btn('Save to plan').isDisabled(), true)
  assert.deepEqual(await subjects(), [])
  await wait('Mon 09:00–10:00')
  await wait('Wed 11:00–12:00')
  await radio('TUT002').check()

  // A new portal rendering must invalidate the old pick before allowing a save.
  const seats = t
    .locator('[id="mainForm:ComponentTable"] tbody tr')
    .filter({ hasText: 'TUT002' })
    .locator('td')
    .nth(8)
  await seats.evaluate((el) => (el.textContent = '0'))
  await p.locator('input[value="TUT002"]:disabled').waitFor()
  assert.equal(await btn('Save to plan').isDisabled(), true)
  assert.deepEqual(await subjects(), [])
  await seats.evaluate((el) => (el.textContent = '12'))
  await radio('TUT002').check()
  await btn('Save to plan').click()
  await wait('Basic search ready')
  await wait('LEC001 · TUT002')
  const [saved] = await subjects()
  assert.equal(saved.code, 'COMP1234')
  assert.equal(saved.title, 'Programming Fundamentals')
  assert.equal(saved.choices[0].group, '221')
  assert.deepEqual(saved.choices[0].components, ['LEC001', 'TUT002'])
  assert.equal(saved.choices[0].slots.length, 2)
  assert.equal(await cartRows.count(), 0)

  await course('COMP1234').click()
  await btn('Find another class').click()
  await p.locator('.result').filter({ hasText: 'COMP1234' }).getByText('In this plan').waitFor()
  await btn('COMP1234 group 221').click()
  await radio('TUT001').check()
  await btn('Add as backup').click()
  await wait('Basic search ready')
  await wait('Backup 1')
  assert.equal((await subjects())[0].choices.length, 2)
  await course('COMP1234').click()
  await wait('Edit subject')
  assert.equal(await p.getByRole('textbox').count(), 0)
  await shot('edit')
  await btn('Move Fallback 1 up').click()
  assert.equal(await btn('Find another class').isDisabled(), true)
  assert.match(await p.getByRole('group', { name: 'First choice' }).innerText(), /TUT001/)
  await btn('Move First choice down').click()
  await btn('Save subject').click()
  await finder.fill('BSE2345')
  await btn('BSE2345 group 222').click()
  await wait('Building Services')
  assert.equal(await radio('LEC002').isChecked(), true)
  await btn('Save to plan').click()
  await wait('Basic search ready')
  assert.equal(await cartRows.count(), 0)
  assert.equal(await t.locator('body').getAttribute('data-unsafe'), null)
  await btn('Move BSE2345 up').click()
  assert.equal(await p.locator('.courseTitle strong').first().innerText(), 'BSE2345')
  await btn('Move COMP1234 up').click()
  await btn('Manage plan').click()
  await btn('Duplicate saved plan').click()
  await wait('Plan A copy')
  await p.getByLabel('Choose plan').selectOption('0')
  await p.reload()
  await wait('COMP1234')
  await wait('Basic search ready')
  await shot('plan')
  for (const width of [290, 320, 400]) {
    await p.setViewportSize({ width, height: 700 })
    assert.equal(await p.evaluate(() => document.body.scrollWidth <= innerWidth), true)
  }
  await t.evaluate(() =>
    document.body.insertAdjacentHTML('afterbegin', '<h2 id="queue">You are in the queue</h2>'),
  )
  await wait('In the queue')
  await assertNoSearchActions()
  await shot('queue')
  await t.locator('#queue').evaluate((e) => e.remove())
  await wait('Basic search ready')
  await btn('Run').click()
  await wait('Run finished')
  await shot('activity')
  const result = await cartRows.allInnerTexts()
  assert.equal(result.length, 2)
  assert.match(result[0], /COMP1234\s+3\s+221\s+LEC001, TUT002/)
  assert.match(result[1], /BSE2345.*222.*LEC002/)
  assert.equal(await t.locator('body').getAttribute('data-unsafe'), null)
  console.log('Mock timings from Activity:', await p.locator('.log.done small').allTextContents())
  await p.locator('main > .secondary').click()
  await t.evaluate(() => {
    const confirm = document.getElementById('mainForm:confirmButton')
    confirm.type = 'submit'
    confirm.value = 'Confirm'
    confirm.insertAdjacentHTML(
      'beforebegin',
      '<input type="submit" id="mainForm:modifyButton" value=" Modify">',
    )
  })
  await wait('Review in eStudent')
  await assertNoSearchActions()
  await t.goto(live)
  await wait('OFFICIAL')
  await btn('Prepare COMP1234').click()
  await wait('Run finished')
  assert.deepEqual(await t.locator('input:checked').evaluateAll((els) => els.map((el) => el.value)), [
    'LEC001',
    'TUT002',
  ])
  assert.equal(await cartRows.count(), 0)
  await p.locator('main > .secondary').click()
  await p.locator('input[value="TUT002"]:checked').waitFor()
  assert.equal(await btn('Back to search').count(), 0)
  await t.locator('[value="TUT002"]').uncheck()
  await wait('Choose one tutorial to continue.')
  await t.locator('[value="TUT001"]').check()
  await p.locator('input[value="TUT001"]:checked').waitFor()
  assert.equal(await radio('TUT002').isChecked(), false)
  await btn('Update class times').click()
  await p.getByText(/Saved to Plan A/).waitFor()
  assert.equal((await subjects())[0].choices.length, 2)
  assert.equal(await cartRows.count(), 0)
  assert.equal(await t.locator('body').getAttribute('data-unsafe'), null)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · reminders, prefix and title filtering, debounced Mock search, class validation, backups, persistence, responsive layouts, queue, Mock batch and Official selection sync',
  )
} catch (e) {
  console.log(errors, await p.locator('body').innerText())
  await shot('error')
  throw e
} finally {
  await ctx.close()
}
