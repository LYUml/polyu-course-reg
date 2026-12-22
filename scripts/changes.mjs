// A class switch stages a new combination through Add to Cart. Never drop the original or confirm.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const dist = resolve(process.argv[2] ?? 'dist')
const mock =
  'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf'
const live = mock.replace('mock-', '')
const html = await readFile('tests/fixtures/mock.html', 'utf8')
const body = html.replace(
  '<tbody></tbody>',
  `<tbody>
  <tr id="registered">
    <td><input type="button" value="Drop"></td>
    <td>COMP1234</td><td>3</td><td>221</td><td>LEC001<br>TUT001</td>
    <td>Registered - Pre-assigned<br>Need approval before dropping</td><td>Yes</td>
  </tr>
</tbody>`,
)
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
  ctx.setDefaultTimeout(8000)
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
  const panel = await ctx.newPage()
  panel.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => panel.getByRole('button', { name, exact: true })
  const radio = (name) => panel.getByRole('radio', { name, exact: true })
  const wait = (text) => panel.getByText(text, { exact: true }).first().waitFor()
  const run = btn('Run')
  const back = panel.locator('main > .secondary')
  const order = () => panel.locator('.course .courseTitle strong').allTextContents()
  const subjects = () =>
    panel.evaluate(async () => {
      const { plans, index } = await chrome.storage.local.get(['plans', 'index'])
      return plans[index].subjects
    })
  await panel.goto(new URL('index.html', worker.url()).href)
  await btn('Manage plan').click()
  await panel.getByLabel('Academic term').selectOption('2026-27 Semester 2')
  await panel.getByLabel('After all steps match').selectOption('cart')
  await btn('Save changes').click()
  await wait('Choose your first subject')
  assert.deepEqual(await subjects(), [])

  const portal = await ctx.newPage()
  portal.on('pageerror', (e) => errors.push(e.message))
  const cart = portal.locator('[id="mainForm:selectedSubjectTable"] tbody tr')
  const actions = () => portal.evaluate(() => window.changeTest)
  async function visit(route, variant = 'original') {
    await portal.goto(route)
    await portal.bringToFront()
    await portal.evaluate((variant) => {
      const row = document.getElementById('registered')
      if (variant === 'changed origin') row.cells[4].textContent = 'LEC001, TUT003'
      if (variant === 'changed approval') row.cells[5].textContent = 'Registered - Pre-assigned'
      if (variant === 'already registered') row.cells[4].textContent = 'TUT002, LEC001'
      const log = (window.changeTest = { queries: [], additions: [], unsafe: [] })
      // Only the fixture's response to Add to Cart can update the existing record.
      const guard = new MutationObserver(() => log.unsafe.push('registered row edited'))
      guard.observe(row, {
        subtree: true,
        attributes: true,
        childList: true,
        characterData: true,
      })
      new MutationObserver((changes) => {
        if (changes.some((change) => [...change.removedNodes].includes(row))) log.unsafe.push('row removed')
      }).observe(row.parentElement, { childList: true })
      document.addEventListener(
        'click',
        (event) => {
          const target = event.target
          if (row.contains(target) || target.id === 'mainForm:confirmButton') log.unsafe.push(target.value)
          if (target.id === 'mainForm:basicSearchButton')
            log.queries.push(document.getElementById('mainForm:basicSearchSubjectCode').value)
          if (target.id !== 'mainForm:selectButton') return
          const groups = document.getElementById('mainForm:selectCompSubjectGroup')
          const code = groups.closest('tr').cells[1].textContent
          log.additions.push(code)
          if (code !== row.cells[1].textContent) return // ordinary Add uses mock.html
          event.preventDefault()
          event.stopImmediatePropagation()
          if (guard.takeRecords().length) log.unsafe.push('registration edited before cart action')
          const checked = Array.from(document.querySelectorAll('#stage input:checked'), (box) => box.value)
          row.cells[3].textContent = groups.selectedOptions[0].label.split('(')[0]
          row.cells[4].textContent = checked.join(', ')
          row.cells[5].textContent = 'Change'
          guard.takeRecords()
          window.searchPage()
        },
        true,
      )
    }, variant)
    await wait(route === mock ? 'MOCK' : 'OFFICIAL')
    await wait('Basic search ready')
  }
  const registered = () => portal.locator('#registered').evaluate((row) => row.outerHTML)
  async function runMixed(expected) {
    await run.click()
    await back.waitFor()
    assert.equal(await panel.locator('.log.done').count(), 2)
    assert.equal(await cart.count(), 2)
    assert.match(await cart.nth(0).innerText(), /COMP1234\s+3\s+221\s+LEC001, TUT002\s+Change/)
    assert.match(await cart.nth(1).innerText(), /BSE2345\s+3\s+222\s+LEC002/)
    const log = await actions()
    assert.deepEqual(log.additions, expected)
    assert.deepEqual(log.unsafe, [])
    await back.click()
    await wait('Basic search ready')
  }
  const change = panel.locator('.course').filter({ hasText: 'COMP1234' })
  async function checkChange() {
    await change.getByText('From', { exact: true }).waitFor()
    await change.getByText('To', { exact: true }).waitFor()
    await change.getByText('LEC001 · TUT001', { exact: true }).waitFor()
    await change.getByText('LEC001 · TUT002', { exact: true }).waitFor()
    await change.getByText(/approval/i).waitFor()
    const saved = (await subjects()).find((s) => s.code === 'COMP1234')
    assert.deepEqual(saved.from, { group: '221', components: ['LEC001', 'TUT001'], approval: true })
    assert.equal(saved.choices.length, 1)
    assert.equal(saved.choices[0].group, '221')
    assert.deepEqual(saved.choices[0].components, ['LEC001', 'TUT002'])
  }
  try {
    await visit(mock)
    const initial = await registered()
    await btn('Change class').click()
    await btn('Change COMP1234').click()
    await btn('COMP1234 group 221').click()
    await radio('TUT001').check()
    assert.equal(await btn('Save change').isDisabled(), true)
    assert.deepEqual(await subjects(), [])
    await radio('TUT002').check()
    await btn('Save change').click()
    await wait('Basic search ready')
    await checkChange()
    assert.deepEqual(await order(), ['COMP1234'])
    assert.equal(await registered(), initial)
    assert.equal(await cart.count(), 1)
    assert.deepEqual(await actions(), { queries: ['COMP1234'], additions: [], unsafe: [] })

    await panel.getByRole('textbox', { name: 'Find subject' }).fill('BSE2345')
    await btn('BSE2345 group 222').click()
    await btn('Save to plan').click()
    await wait('Basic search ready')
    await btn('Move BSE2345 up').waitFor()
    assert.deepEqual(await order(), ['COMP1234', 'BSE2345'])
    await run.waitFor()
    assert.equal(await cart.count(), 1)
    assert.deepEqual(await actions(), { queries: ['COMP1234', 'BSE2345'], additions: [], unsafe: [] })

    await btn('Move BSE2345 up').click()
    await panel.waitForFunction(async () => {
      const { plans, index } = await chrome.storage.local.get(['plans', 'index'])
      return plans[index].subjects[0].code === 'BSE2345'
    })
    await panel.reload()
    await wait('Basic search ready')
    await checkChange()
    assert.deepEqual(await order(), ['BSE2345', 'COMP1234'])
    await runMixed(['BSE2345', 'COMP1234'])

    // Repeat the plan without duplicating either cart action.
    const staged = await actions()
    await run.click()
    await back.waitFor()
    assert.deepEqual(await actions(), staged)
    assert.equal(await cart.count(), 2)
    await back.click()

    // A saved plan never starts just because a live page opens.
    await btn('Move COMP1234 up').click()
    await visit(live)
    await checkChange()
    assert.deepEqual(await order(), ['COMP1234', 'BSE2345'])
    await run.waitFor()
    assert.equal(await registered(), initial)
    assert.equal(await cart.count(), 1)
    assert.deepEqual(await actions(), { queries: [], additions: [], unsafe: [] })
    await runMixed(['COMP1234', 'BSE2345'])

    // Restore a run interrupted between group opening and component selection.
    await visit(mock)
    await portal.evaluate(() => window.componentsPage('COMP1234', '41'))
    await btn('Continue plan').click()
    await back.waitFor()
    assert.equal(await panel.locator('.log.done').count(), 2)
    assert.deepEqual(await actions(), {
      queries: ['BSE2345'],
      additions: ['COMP1234', 'BSE2345'],
      unsafe: [],
    })
    await back.click()

    for (const variant of ['changed origin', 'changed approval']) {
      await visit(mock, variant)
      const before = await registered()
      await run.click()
      await back.waitFor()
      await wait('Paused for review')
      assert.equal(await registered(), before)
      assert.equal(await cart.count(), 1)
      assert.deepEqual(await actions(), { queries: [], additions: [], unsafe: [] })
      await back.click()
    }

    // Registration in the proposed combination is already a match, regardless of component order.
    await visit(mock, 'already registered')
    await panel.reload()
    await wait('Registered in eStudent')
    await run.click()
    await back.waitFor()
    assert.deepEqual(await actions(), { queries: ['BSE2345'], additions: ['BSE2345'], unsafe: [] })
    assert.equal(await cart.count(), 2)
    await back.click()

    // An unavailable addition obeys the stored policy, even after a panel restart.
    // Exercise Back from a full component without touching the original registration.
    await btn('Move BSE2345 up').click()
    for (const policy of ['pause', 'continue']) {
      await visit(mock)
      await portal.evaluate(() => {
        document.addEventListener('click', (event) => {
          if (event.target.value !== '+') return
          const group = document.getElementById('mainForm:selectCompSubjectGroup')
          if (group?.closest('tr').cells[1].textContent === 'BSE2345')
            document.getElementById('mainForm:ComponentTable').rows[1].cells[8].textContent = '0'
        })
      })
      await btn('Manage plan').click()
      await panel.getByLabel('If no choice is available for an addition').selectOption(policy)
      await btn('Save changes').click()
      await panel.waitForFunction(async (policy) => {
        const { plans, index } = await chrome.storage.local.get(['plans', 'index'])
        return plans[index].onUnavailable === policy
      }, policy)
      await panel.reload()
      await run.click()
      await back.waitFor()
      const pause = policy === 'pause'
      await wait(pause ? 'Paused for review' : 'Review skipped subjects')
      assert.deepEqual(await actions(), {
        queries: pause ? ['BSE2345'] : ['BSE2345', 'COMP1234'],
        additions: pause ? [] : ['COMP1234'],
        unsafe: [],
      })
      assert.equal(await cart.count(), 1)
      await back.click()
    }
    // The user can interrupt a plan while waiting for a response. No retry or later step.
    await visit(mock)
    await portal.evaluate(() => {
      document.getElementById('mainForm:basicSearchButton').onclick = () => {}
    })
    await run.click()
    await portal.waitForFunction(() => window.changeTest.queries.length === 1)
    await btn('Stop').click()
    await wait('Paused for review')
    assert.deepEqual(await actions(), { queries: ['BSE2345'], additions: [], unsafe: [] })
    await back.click()

    // A real JSF postback can replace the entire document. The next document
    // renders the response, and the panel must pick it up without another Search.
    await btn('Manage plan').click()
    await btn('New plan').click()
    await wait('Plan B')
    assert.deepEqual(await subjects(), [])
    await portal.addInitScript(() => {
      const key = 'mock-postback'
      const events = JSON.parse(sessionStorage.getItem(key) ?? '[]')
      document.addEventListener(
        'click',
        (event) => {
          const control = event.target
          if (control.id === 'mainForm:basicSearchButton') {
            event.stopImmediatePropagation()
            events.push(document.getElementById('mainForm:basicSearchSubjectCode').value)
            sessionStorage.setItem(key, JSON.stringify(events))
            if (events.length === 1) location.reload()
          } else if (
            control.closest('#registered') ||
            ['mainForm:selectButton', 'mainForm:confirmButton'].includes(control.id)
          ) {
            events.push('Unexpected action: ' + control.value)
            sessionStorage.setItem(key, JSON.stringify(events))
          }
        },
        true,
      )
      if (events.length === 1)
        document.addEventListener('DOMContentLoaded', () => {
          document.getElementById('mainForm:basicSearchSubjectCode').value = events[0]
          // Reuse the fixture's renderer directly, without a second button click.
          setTimeout(() => document.getElementById('mainForm:basicSearchButton').onclick(), 350)
        })
    })
    await visit(mock)
    await btn('Change class').click()
    await Promise.all([
      portal.waitForEvent(
        'framenavigated',
        (frame) => frame === portal.mainFrame() && frame.url() === mock,
      ),
      btn('Change COMP1234').click(),
    ])
    await portal.getByText('Programming Fundamentals', { exact: true }).waitFor()
    await btn('COMP1234 group 221').waitFor()
    assert.equal(await btn('COMP1234 group 221').isEnabled(), true)
    assert.deepEqual(await portal.evaluate(() => JSON.parse(sessionStorage.getItem('mock-postback'))), [
      'COMP1234',
    ])
    assert.equal(await registered(), initial)
    assert.equal(await cart.count(), 1)
    assert.deepEqual(await subjects(), [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS · ordered mixed plans on both fixture routes, no drop or confirmation, repeat runs, stale class and approval guards, saved skip/pause, stop and delayed JSF reload',
    )
  } catch (error) {
    console.error(errors, await actions(), (await panel.locator('body').innerText()).slice(0, 800))
    throw error
  }
} finally {
  await ctx.close()
}
