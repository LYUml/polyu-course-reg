// The browser is offline. Only the synthetic Mock document is served on the portal origin.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const dist = resolve(process.argv[2] ?? 'dist')
const mock =
  'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf'
const live = mock.replace('mock-', '')
const html = await readFile('tests/fixtures/mock.html', 'utf8')
const fixture = await readFile('tests/fixtures/pager.js', 'utf8')
const body = html.replace('</body>', () => `<script>${fixture}</script></body>`)
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  offline: true,
  viewport: { width: 370, height: 780 },
  args: [
    '--disable-background-networking',
    '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + dist,
    '--load-extension=' + dist,
  ],
})

try {
  ctx.setDefaultTimeout(9000)
  const errors = []
  await ctx.route('**/*', (route) => {
    const request = route.request()
    if (request.url().startsWith('chrome-extension:')) return route.continue()
    if ([mock, live].includes(request.url()) && request.method() === 'GET' && request.isNavigationRequest())
      return route.fulfill({ contentType: 'text/html', body })
    errors.push('Blocked ' + request.url())
    return route.abort()
  })
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  const panelUrl = new URL('index.html', worker.url()).href
  const panel = await ctx.newPage()
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const search = panel.getByRole('textbox', { name: 'Find subject', exact: true })
  const codes = () => panel.locator('.result strong').allTextContents()
  const text = (name) => panel.getByText(name, { exact: true })
  panel.on('pageerror', (e) => errors.push(e.message))
  await panel.goto(panelUrl)
  await button('Manage plan').click()
  await panel.getByLabel('Academic term').selectOption('2026-27 Semester 2')
  await button('Save changes').click()
  await panel.getByText('Choose your first subject').waitFor()
  const portal = await ctx.newPage()
  portal.on('pageerror', (e) => errors.push(e.message))
  const log = () => portal.evaluate(() => window.pagerTest)
  const cart = () =>
    portal.evaluate(() => [
      document.getElementById('mainForm:selectedSubjectTable').outerHTML,
      document.getElementById('mainForm:waitListSubjectTable').outerHTML,
      document.body.dataset.unsafe ?? null,
    ])
  const offered = ['COMP1234', 'COMP2345', 'COMP3456']
  const activePage = (page) =>
    portal.locator('.rich-datascr-act').filter({ hasText: new RegExp('^' + page + '$') })

  async function start(scenario = 'normal', existingPage = 0, route = mock) {
    // A new document resets any per-page state, including in-flight observers.
    await panel.goto('about:blank')
    await portal.goto(route)
    await portal.bringToFront()
    await portal.evaluate((value) => {
      window.pagerTest.scenario = value
    }, scenario)
    const before = await cart()
    if (existingPage) {
      await portal.locator('[id="mainForm:basicSearchSubjectCode"]').fill('COMP')
      await portal.getByRole('button', { name: 'Search', exact: true }).click()
      await activePage(1).waitFor()
      if (existingPage !== 1) {
        await portal
          .locator('td.rich-datascr-inact')
          .filter({ hasText: new RegExp('^' + existingPage + '$') })
          .click()
        await activePage(existingPage).waitFor()
      }
      if (scenario === 'empty-start') {
        // Initial page offers no selectable rows. The other two pages still do.
        await portal.locator('[id="mainForm:basicSearchTable"] input[value="+"]').evaluateAll((buttons) => {
          for (const button of buttons) button.disabled = true
        })
      }
    }
    await panel.goto(panelUrl)
    await text('Basic search ready').waitFor()
    if (!existingPage) await search.fill('COMP')
    return before
  }

  async function checkList(origin = 1) {
    for (const code of offered) await text(code).waitFor()
    await activePage(origin).waitFor()
    // The page boundary duplicate must be merged. A disabled +, missing selector,
    // full-only group, already registered subject or waitlist entry cannot be offered.
    assert.deepEqual((await codes()).sort(), offered)
    assert.equal(await button('COMP1234 group 2211').isDisabled(), true)
    assert.equal(await button('COMP1234 group 221').isEnabled(), true)
    const before = await log()
    assert.deepEqual(before.queries, ['COMP'])
    const scan = origin === 1 ? before.turns : before.turns.slice(1)
    assert.deepEqual([...new Set([origin, ...scan])].sort(), [1, 2, 3])
    assert.equal(scan.at(-1), origin, 'Pagination must return to the original page')
    assert.deepEqual(before.opened, [])
    await search.fill('network')
    await text('Programming Fundamentals').waitFor({ state: 'hidden' })
    assert.deepEqual((await codes()).sort(), ['COMP2345', 'COMP3456'])
    await button('Clear search').click()
    await text('Programming Fundamentals').waitFor()
    assert.deepEqual((await codes()).sort(), offered)
    assert.deepEqual(await log(), before, 'Filtering by title should not cause a new portal lookup')
  }

  async function checkGroup(code, group, label, component, before) {
    await button(code + ' group ' + group).click()
    await panel.getByRole('radio', { name: component }).waitFor()
    const actual = await portal
      .locator('[id="mainForm:selectCompSubjectGroup"]')
      .evaluate((select) => [select.closest('tr').cells[1].textContent, select.selectedOptions[0].text])
    assert.deepEqual(actual, [code, label])
    assert.deepEqual((await log()).opened, [[code, label]])
    assert.deepEqual(await cart(), before)
  }

  try {
    const initial = await start('normal', 1)
    await checkList()
    await checkGroup('COMP2345', '321', '321(8)', 'LEC003', initial)
    const middle = await start('normal', 2)
    await checkList(2)
    await checkGroup('COMP3456', '421', '421(9)', 'LEC004', middle)
    const queried = await start()
    await checkList()
    await checkGroup('COMP3456', '421', '421(9)', 'LEC004', queried)
    for (const scenario of ['stale', 'queue']) {
      const original = await start(scenario)
      await portal.waitForFunction(() => window.pagerTest.turns.length > 0)
      if (scenario === 'queue') {
        await text('In the queue').waitFor()
        assert.equal(await search.count(), 0)
      } else {
        await portal.waitForFunction(
          () => document.getElementById('mainForm:basicSearchSubjectCode').value === 'BSE',
        )
        await panel.locator('.offering').first().waitFor({ state: 'hidden' })
      }
      // Give any delayed transition and the Finder debounce a chance to fire.
      await portal.waitForTimeout(1100)
      assert.deepEqual(await codes(), [])
      const actions = await log()
      assert.deepEqual(actions.queries, ['COMP'])
      assert.equal(actions.turns.length, 1)
      assert.deepEqual(actions.opened, [])
      assert.deepEqual(await cart(), original)
    }
    // A saved plan is ready to run without navigating a hidden results list.
    await panel.evaluate(async () => {
      const { plans, index } = await chrome.storage.local.get(['plans', 'index'])
      plans[index].subjects = [
        {
          id: 'saved',
          code: 'BSE2345',
          waitlist: false,
          choices: [{ group: '222', components: ['LEC002'] }],
        },
      ]
      await chrome.storage.local.set({ plans })
    })
    const saved = await start('empty-start', 2)
    const show = button('Show eStudent results')
    await show.waitFor()
    const run = button('Run')
    await run.waitFor()
    assert.ok(await run.isEnabled())
    assert.deepEqual(await codes(), [])
    assert.deepEqual((await log()).turns, [2], 'Only the initial manual page choice should appear')
    await show.click()
    await checkList(2)
    const collected = await log()
    await button('Hide').click()
    await show.click()
    await button('COMP3456 group 421').waitFor()
    assert.deepEqual(await log(), collected, 'Reopening collected results must not repeat pagination')
    assert.deepEqual(await cart(), saved)
    const liveCart = await start('normal', 2, live)
    await text('OFFICIAL').waitFor()
    await show.waitFor()
    assert.deepEqual((await log()).turns, [2])
    await show.click()
    await checkList(2)
    const afterShow = await log()
    await search.fill('BSE2345')
    await portal.waitForTimeout(850)
    assert.deepEqual(await log(), afterShow, 'Typing another code must not submit an Official search')
    assert.deepEqual(await cart(), liveCart)
    assert.deepEqual(errors, [])
    console.log(
      'PASS · 3 pages, exclusions, duplicates, local filtering, exact group opening, stale search, queue, saved plan with deferred pagination, cached results and no auto Official search',
    )
  } catch (error) {
    console.error(errors, await log(), (await panel.locator('body').innerText()).slice(0, 600))
    throw error
  }
} finally {
  await ctx.close()
}
