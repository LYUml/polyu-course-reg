// Exercise Mock export and Official import exclusively against offline, invented documents.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const dist = resolve(process.argv[2] ?? 'dist')
const home = 'https://www38.polyu.edu.hk/eStudent/secure/home.jsf'
const root = new URL('my-subject-registration/mock-subject-register-', home).href
const terms = root + 'select-acad-year-sem.jsf'
const liveTerms = terms.replace('mock-', '')
const basic = root + 'select-subject.jsf'
const live = basic.replace('mock-', '')
const completed = root + 'preview-confirmation.jsf'
const receipt = completed.replace('mock-', '')
const plan = {
  name: 'Switch tutorial',
  term: '2026-27 Semester 2',
  subjects: [
    {
      id: 'switch',
      code: 'COMP1234',
      title: 'Programming Fundamentals',
      waitlist: false,
      from: { group: '221', components: ['LEC001', 'TUT001'], approval: true },
      choices: [{ group: '221', components: ['LEC001', 'TUT002'] }],
    },
  ],
}
const emptyCart = await readFile('tests/fixtures/mock.html', 'utf8')
const fixture = emptyCart.replace(
  '<tbody></tbody>',
  `<tbody><tr id="registered"><td><input type="button" value="Drop"></td>
    <td>COMP1234</td><td>3</td><td>221</td><td>LEC001<br>TUT001</td>
    <td>Registered - Pre-assigned Need approval before dropping</td><td></td></tr></tbody>`,
)
const pages = new Map([
  [
    home,
    `<div id="home-container"><a href="${terms}">Mock Subject Registration</a>
    <a href="${liveTerms}">Subject Registration</a></div>`,
  ],
  [
    terms,
    `<form>Academic Year / Semester: <select id="term"><option value="s1">2026/27 Semester 1</option>
    <option value="s2">2026/27 Semester 2</option></select><input id="mainForm:nextButton" type="button" value="Go"></form>`,
  ],
  [basic, fixture],
  [live, fixture.replaceAll('Mock Subject Registration', 'Subject Registration')],
  [
    completed,
    `<h1>Mock Subject Registration Completed!</h1>
    <p>You have successfully completed the Mock Subject Registration. Please note that all subjects you have selected during this mock subject registration will NOT be recorded in your cumulative subject registration record as this is a mock exercise for you to familiarize yourself with the subject registration procedures on web.</p>`,
  ],
  [
    receipt,
    `<div>2. Preview and Confirm Subject(s) 3. View Results</div><p>Academic Year: 2026/27 Semester 2</p>
    <p>The following subject(s) have been registered successfully.</p>
    <p>Reference No. 000012345678</p><h2>Registered Subject(s)</h2>
    <table><tr><th>Subject Code</th><th>Subject Title</th><th>Credit</th>
      <th>Subject Group</th><th>Component</th><th>Subject Registration Type</th></tr>
      <tr><td>COMP1234</td><td>Programming Fundamentals</td><td>3</td><td>221</td>
        <td>LEC001<br>TUT002</td><td>Registered - Pre-assigned</td></tr></table>`,
  ],
])
pages.set(liveTerms, pages.get(terms))
const preview = `<h2>Preview and Confirm Subject(s)</h2>
  <p>The registration process is NOT YET COMPLETED!</p>
  <table id="mainForm:selectedSubjectTable"><thead><tr><th>Changes Request Pending</th><th>Waitlist available if no vacancy</th>
    <th>Subject Code</th><th>Subject Title</th><th>Subject Group</th><th>Component</th>
  </tr></thead><tbody><tr><td>To Change GROUP/COMPONENT</td><td></td>
    <td>COMP1234</td><td>Programming Fundamentals</td><td>221</td><td>LEC001<br>TUT002</td>
  </tr></tbody></table>
  <input id="mainForm:confirmButton" type="submit" value="Confirm">
  <input id="mainForm:modifyButton" type="submit" value="Modify">`

const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  offline: true,
  viewport: { width: 370, height: 860 },
  args: [
    '--disable-background-networking',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + dist,
    '--load-extension=' + dist,
  ],
})
try {
  await mkdir('work', { recursive: true })
  ctx.setDefaultTimeout(8000)
  const visits = []
  await ctx.route('**/*', (route) => {
    const r = route.request()
    if (r.url().startsWith('chrome-extension:')) return route.continue()
    visits.push(r.url())
    if (!r.isNavigationRequest() || r.method() !== 'GET' || !pages.has(r.url())) return route.abort()
    return route.fulfill({ contentType: 'text/html', body: pages.get(r.url()) })
  })
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  await worker.evaluate((p) => chrome.storage.local.set({ plans: [p], index: 0 }), plan)
  const panel = await ctx.newPage()
  const button = (name) => panel.getByRole('button', { name, exact: true })
  const run = button('Run')
  const manualMode = button('Manual')
  const timedMode = button('Scheduled')
  const start = panel.getByLabel('Start time (HKT)', { exact: true })
  const cancel = button('Cancel scheduled run')
  const heading = (name) => panel.getByRole('heading', { name, exact: true }).waitFor()
  await panel.emulateMedia({ colorScheme: 'light' })
  await panel.goto(new URL('index.html', worker.url()).href)
  const portal = await ctx.newPage()
  await portal.addInitScript(
    ({ basic, completed, live, liveTerms, receipt, preview }) => {
      const record = (value) => {
        const events = JSON.parse(sessionStorage.getItem('events') ?? '[]')
        events.push(value)
        sessionStorage.setItem('events', JSON.stringify(events))
      }
      document.addEventListener(
        'click',
        (e) => {
          const input = e.target
          if (!(input instanceof HTMLInputElement)) return
          record(input.value)
          if (input.id === 'mainForm:nextButton' && document.querySelector('#term').value === 's2')
            location.assign(location.href === liveTerms ? live : basic)
          if (input.id === 'mainForm:selectButton') {
            const row = document.getElementById('registered')
            if (!row) return // The empty-cart fixture handles additions itself.
            e.stopImmediatePropagation()
            row.cells[4].textContent = Array.from(
              document.querySelectorAll('#stage input:checked'),
              (x) => x.value,
            ).join(', ')
            row.cells[5].textContent = 'Change'
            window.searchPage()
          }
          if (input.value === 'Proceed to Preview') {
            e.stopImmediatePropagation()
            const pending = document.getElementById('registered')
              ? preview
              : preview.replace('To Change GROUP/COMPONENT</td><td>', 'To Add</td><td>YES')
            input.form.method = 'post'
            input.form.action = location.href === live ? receipt : completed
            input.form.innerHTML =
              sessionStorage.getItem('wrong') === 'true' ? pending.replace('TUT002', 'TUT003') : pending
          }
        },
        true,
      )
      document.addEventListener('submit', (e) => {
        e.preventDefault()
        record('Submit ' + e.submitter?.value)
        if (e.submitter?.value === 'Confirm') location.assign(e.target.action)
      })
    },
    { basic, completed, live, liveTerms, receipt, preview },
  )

  const clicks = () => portal.evaluate(() => JSON.parse(sessionStorage.getItem('events') ?? '[]'))
  async function open(url, wrong) {
    visits.length = 0
    await portal.goto(url)
    await portal.evaluate((wrong) => {
      sessionStorage.setItem('events', '[]')
      sessionStorage.setItem('wrong', String(wrong))
    }, wrong)
  }
  async function checkOfficial(selected) {
    await panel.mouse.move(1, 1)
    const colors = await button('Official').evaluate((el) => {
      const style = getComputedStyle(el)
      // Compare the computed RGB color to the theme's hex token in a common format.
      const color = document.createElement('canvas').getContext('2d')
      color.fillStyle = style.backgroundColor
      return {
        background: color.fillStyle,
        action: style.getPropertyValue('--action').trim(),
        foreground: style.color,
      }
    })
    assert.equal(await button('Official').getAttribute('aria-pressed'), String(selected))
    assert.equal(await button('Mock').getAttribute('aria-pressed'), String(!selected))
    assert.equal(colors.background === colors.action, selected)
    if (selected) assert.equal(colors.foreground, 'rgb(255, 255, 255)')
  }
  async function checkMode(manual, url) {
    await run.waitFor()
    const footer = panel.locator('footer')
    assert.deepEqual(
      (await footer.getByRole('button').allTextContents()).map((label) => label.trim()),
      ['Manual', 'Scheduled', 'Run'],
    )
    assert.equal(await manualMode.getAttribute('aria-pressed'), String(manual))
    assert.equal(await timedMode.getAttribute('aria-pressed'), String(!manual))
    assert.equal(await start.isVisible(), !manual)
    assert.equal(await run.isEnabled(), true)
    assert.doesNotMatch(await footer.innerText(), /Run unlocks/)
    assert.equal(await panel.getByRole('dialog').count(), 0)
    assert.deepEqual(visits, [url])
    assert.deepEqual(await clicks(), [])
  }
  await portal.goto(basic)
  await portal.bringToFront()
  await panel.getByText('MOCK', { exact: true }).waitFor()
  const saved = panel.waitForEvent('download')
  await button('Export plan').click()
  const file = await saved
  const buffer = await readFile(await file.path())
  assert.deepEqual(JSON.parse(buffer.toString()), plan)
  assert.deepEqual(await clicks(), [])

  const expected = ['Go', 'Search', '+', 'LEC001', 'TUT002', 'Add to Cart', 'Proceed to Preview']
  for (const mode of ['preview', 'wrong', 'exact']) {
    await open(home, mode === 'wrong')
    if (mode !== 'exact') {
      // The optional stop at Preview belongs to plan settings, never a second launch button.
      await worker.evaluate(
        (p) => chrome.storage.local.set({ plans: [p] }),
        mode === 'preview' ? { ...plan, finish: 'review' } : plan,
      )
      await panel.reload()
    }
    await button('Mock').waitFor()
    assert.equal(await button('Mock').getAttribute('aria-pressed'), 'true')
    await checkMode(true, home)
    if (mode === 'preview') {
      await button('Official').click()
      await checkMode(true, home)
      await button('Mock').click()
    }
    await run.click()
    await panel.locator('main > .secondary').waitFor()
    const success = mode === 'exact'
    const result = await panel.locator('main').innerText()
    assert.deepEqual(visits, success ? [home, terms, basic, completed] : [home, terms, basic], result)
    assert.deepEqual(
      await clicks(),
      success ? [...expected, 'Confirm', 'Submit Confirm'] : expected,
      result,
    )
    await heading(success ? 'Mock completed' : mode === 'preview' ? 'Preview ready' : 'Paused for review')
    if (success) {
      await panel.reload()
      await button('Activity').click()
      await heading('Mock completed')
    } else {
      const manual = portal.getByRole('button', { name: 'Confirm', exact: true })
      await manual.waitFor()
      if (mode === 'preview') {
        await manual.click()
        await heading('Mock completed')
        assert.equal(await panel.getByText(/Not submitted/).count(), 0)
      }
    }
    await panel.locator('main > .secondary').click()
  }

  // Seats are available. The Mock preview also advertises a waitlist if they run out.
  const add = structuredClone(plan)
  add.name = 'Add with seats only'
  delete add.subjects[0].from
  assert.equal(add.subjects[0].waitlist, false)
  await worker.evaluate((p) => chrome.storage.local.set({ plans: [p] }), add)
  pages.set(basic, emptyCart)
  await open(home, false)
  await panel.reload()
  await checkMode(true, home)
  assert.match(await panel.locator('#run-scope').innerText(), /Auto-confirm rehearsal/)
  await run.click()
  await panel.locator('main > .secondary').waitFor()
  const addition = await panel.locator('main').innerText()
  assert.deepEqual(visits, [home, terms, basic, completed], addition)
  assert.deepEqual(await clicks(), [...expected, 'Confirm', 'Submit Confirm'], addition)
  await heading('Mock completed')
  pages.set(basic, fixture)
  console.log('PASS · Mock Seats only addition confirms once when the preview offers a waitlist')

  const liveFixture = pages.get(live)
  const registered = pages.get(receipt)
  // The last seat can disappear between the seat check and the school's reply.
  // Even a valid reference and another registered subject cannot prove this add succeeded.
  const waitlisted =
    registered.replace('COMP1234', 'COMP2345').replace('Programming Fundamentals', 'Computer Networks') +
    `<h2>Subject(s) on Waitlist</h2>
    <table><tr><th>Subject Code</th><th>Subject Title</th><th>Credit</th>
      <th>Subject Group</th><th>Component</th><th>Waitlist Position</th></tr>
      <tr><td>COMP1234</td><td>Programming Fundamentals</td><td>3</td><td>221</td>
        <td>LEC001<br>TUT002</td><td>1</td></tr></table>`
  pages.set(live, emptyCart.replaceAll('Mock Subject Registration', 'Subject Registration'))
  for (const { allowed, lostSeat } of [
    { allowed: false, lostSeat: false },
    { allowed: true, lostSeat: false },
    { allowed: false, lostSeat: true },
  ]) {
    pages.set(receipt, lostSeat ? waitlisted : registered)
    const officialAdd = structuredClone(add)
    officialAdd.subjects[0].waitlist = allowed
    await worker.evaluate((p) => chrome.storage.local.set({ plans: [p] }), officialAdd)
    await open(home, false)
    await panel.reload()
    await button('Official').click()
    await checkMode(true, home)
    assert.match(await panel.locator('#run-scope').innerText(), /Auto-submit to eStudent/)
    await run.click()
    await panel.locator('main > .secondary').waitFor()
    const log = await panel.locator('main').innerText()
    assert.deepEqual(visits, [home, liveTerms, live, receipt], log)
    assert.deepEqual(await clicks(), [...expected, 'Confirm', 'Submit Confirm'], log)
    await heading(lostSeat ? 'Check Official results' : 'Official receipt found')
    if (lostSeat) assert.match(log, /waitlist/i)
  }
  pages.set(receipt, registered)
  pages.set(live, liveFixture)
  console.log('PASS · Official confirms available seats once with either preference and flags a lost seat')

  // Simulate another Chrome profile so the original plan cannot mask an import failure.
  await worker.evaluate(() => chrome.storage.local.remove(['plans', 'index']))
  await open(live, true)
  await panel.reload()
  await panel.getByText('OFFICIAL', { exact: true }).waitFor()
  assert.equal(await run.count(), 0)
  await button('Import plan').click()
  const dialog = panel.getByRole('dialog')
  await dialog.locator('input[type=file]').setInputFiles({
    name: file.suggestedFilename(),
    mimeType: 'application/json',
    buffer,
  })
  await heading('Review plan')
  await dialog.getByRole('button', { name: 'Import plan', exact: true }).click()
  await panel.getByText('Saved', { exact: true }).waitFor()
  assert.deepEqual(visits, [live])
  assert.deepEqual(await clicks(), [])
  const steps = expected.slice(1)
  for (const wrong of [true, false]) {
    if (!wrong) {
      await open(home, false)
      await checkOfficial(false)
      await button('Official').click()
      await checkOfficial(true)
      await panel.screenshot({ path: 'work/official-light.png' })
    }
    await checkMode(true, wrong ? live : home)
    await run.click()
    await panel.locator('main > .secondary').waitFor()
    const result = await panel.locator('main').innerText()
    assert.deepEqual(visits, wrong ? [live] : [home, liveTerms, live, receipt], result)
    assert.deepEqual(await clicks(), wrong ? steps : [...expected, 'Confirm', 'Submit Confirm'], result)
    await heading(wrong ? 'Paused for review' : 'Official receipt found')
    if (wrong) await panel.locator('main > .secondary').click()
    else await panel.screenshot({ path: 'work/live-receipt.png' })
  }
  console.log(
    'PASS · offline Mock export to Official import, explicit confirmation once, mismatches stop, preview and Activity persist',
  )

  // Only the offline browser sees this clock. The assigned hour is a suggestion for Official.
  const checklist = new URL('personal-checklist.jsf', live).href
  pages.set(
    checklist,
    `<a href="${terms}">Mock Subject Registration</a>
     <a href="${liveTerms}">Subject Registration</a>
     <select><option>2026/27 Semester 2</option></select>
     <table id="mainForm:personalChecklistTable"><tr><td>Subject Registration - Ug Programmes</td>
     <td>31-Dec-2026 10:00 to 04-Jan-2027 23:59</td></tr></table>`,
  )
  const hkt = (time) => Date.parse('2026-12-31T' + time + '+08:00')
  await panel.clock.install({ time: hkt('09:55:00') })
  await panel.emulateMedia({ colorScheme: 'dark' })

  async function prepare(url) {
    await open(url, false)
    await panel.reload()
    await button('Mock').waitFor()
    assert.equal(await button('Mock').getAttribute('aria-pressed'), 'true')
    await checkMode(true, url)
  }
  async function reach(time, url) {
    await panel.clock.pauseAt(hkt(time) - 100)
    assert.deepEqual(visits, [url])
    assert.deepEqual(await clicks(), [])
    await panel.clock.fastForward(150)
    await panel.clock.resume()
  }

  // Home with no known registration period. Cancel leaves Manual completely idle.
  await prepare(home)
  await timedMode.click()
  await run.click()
  await panel.getByText(/Choose a future date/).waitFor()
  await start.fill('2026-12-31T09:54:00')
  await run.click()
  await panel.getByText(/Choose a future date/).waitFor()
  await checkMode(false, home)
  await start.fill('2026-12-31T09:56:15')
  await checkMode(false, home)
  await run.click()
  await cancel.click()
  await manualMode.click()
  await reach('09:56:15', home)
  await checkMode(true, home)

  // A formal opening time must neither select Official nor disable Manual on Checklist.
  await prepare(checklist)
  await button('Official').click()
  await checkMode(true, checklist)
  await run.click()
  await heading('Official receipt found')
  assert.deepEqual(visits, [checklist, liveTerms, live, receipt])
  assert.deepEqual(await clicks(), [...expected, 'Confirm', 'Submit Confirm'])

  // Rehearse on Mock before that opening. Selecting the trigger must not flip the target.
  await prepare(checklist)
  await panel.screenshot({ path: 'work/mock-manual.png' })
  await timedMode.click()
  await start.fill('2026-12-31T09:58:15')
  await button('Official').click()
  await checkMode(false, checklist)
  assert.equal(Date.parse((await start.inputValue()) + '+08:00'), hkt('10:00'))
  await button('Mock').click()
  assert.equal(Date.parse((await start.inputValue()) + '+08:00'), hkt('09:58:15'))
  await start.blur()
  await checkMode(false, checklist)
  assert.equal(await button('Mock').getAttribute('aria-pressed'), 'true')
  await panel.screenshot({ path: 'work/mock-timed.png' })
  await run.click()
  await cancel.waitFor()
  await reach('09:58:15', checklist)
  await heading('Mock completed')
  assert.deepEqual(visits, [checklist, terms, basic, completed])
  assert.deepEqual(await clicks(), [...expected, 'Confirm', 'Submit Confirm'])

  // Home can suggest the time read in Checklist. A user override takes precedence.
  await prepare(checklist)
  await open(home, false)
  await panel.getByText('Personal Checklist', { exact: true }).waitFor({ state: 'hidden' })
  await checkOfficial(false)
  await button('Official').click()
  await checkMode(true, home)
  await panel.screenshot({ path: 'work/live-manual-choice.png' })
  await timedMode.click()
  await checkMode(false, home)
  await checkOfficial(true)
  assert.equal(Date.parse((await start.inputValue()) + '+08:00'), hkt('10:00'))
  await panel.screenshot({ path: 'work/official-dark.png' })
  await start.fill('2026-12-31T09:59:30')
  await checkMode(false, home)
  await panel.screenshot({ path: 'work/live-custom-time.png' })
  await run.click()
  await cancel.waitFor()
  await reach('09:59:30', home)
  await heading('Official receipt found')
  assert.deepEqual(visits, [home, liveTerms, live, receipt])
  assert.deepEqual(await clicks(), [...expected, 'Confirm', 'Submit Confirm'])

  // Schedule the same Seats only addition through the queue. The offer in
  // Preview must not change its behavior relative to a manual run.
  await worker.evaluate((p) => chrome.storage.local.set({ plans: [p], index: 0 }), add)
  pages.set(live, emptyCart.replaceAll('Mock Subject Registration', 'Subject Registration'))
  pages.set(
    liveTerms,
    '<div id="gate">You are in the queue</div><div hidden id="entry">' + pages.get(terms) + '</div>',
  )
  await prepare(checklist)
  await button('Official').click()
  await timedMode.click()
  await checkMode(false, checklist)
  assert.equal(Date.parse((await start.inputValue()) + '+08:00'), hkt('10:00'))
  await panel.screenshot({ path: 'work/live-schedule.png' })
  await run.click()
  await cancel.waitFor()
  await panel.screenshot({ path: 'work/live-countdown.png' })
  await reach('10:00:00', checklist)
  await panel.getByText(/In the eStudent queue/).waitFor()
  assert.deepEqual(visits, [checklist, liveTerms])
  assert.deepEqual(await clicks(), [])
  await portal.evaluate(() => {
    document.getElementById('gate').remove()
    document.getElementById('entry').hidden = false
  })
  await heading('Official receipt found')
  assert.deepEqual(visits, [checklist, liveTerms, live, receipt])
  assert.deepEqual(await clicks(), [...expected, 'Confirm', 'Submit Confirm'])
  console.log(
    'PASS · single Run for Manual and Scheduled in both targets, no client time lock, cancellation, exact custom timing and queue admission once',
  )
} finally {
  await ctx.close()
}
