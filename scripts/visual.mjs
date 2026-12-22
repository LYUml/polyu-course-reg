// Run with node scripts/visual.mjs against a built extension. No personal browser profile is used.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const dist = resolve('dist')
const out = resolve('work/visual')
const mock =
  'https://www38.polyu.edu.hk/eStudent/secure/my-subject-registration/mock-subject-register-select-subject.jsf'
const fixture = await readFile('tests/fixtures/mock.html', 'utf8')
const viewport = { width: 370, height: 780 }
const term = '2026-27 Semester 2'
const slot = (day, hour) => ({ day, start: hour * 60, end: (hour + 1) * 60 })
const subjects = [
  {
    id: 'first',
    code: 'COMP1234',
    title: 'Programming Fundamentals',
    waitlist: false,
    choices: [
      { group: '221', components: ['LEC001', 'TUT002'], slots: [slot(1, 9), slot(3, 11)] },
      { group: '2211', components: ['LEC001', 'TUT001'], slots: [slot(1, 9), slot(2, 10)] },
    ],
  },
  {
    id: 'second',
    code: 'BSE2345',
    title: 'Building Services',
    waitlist: true,
    choices: [{ group: '222', components: ['LEC002'], slots: [slot(4, 14)] }],
  },
  {
    id: 'third',
    code: 'ELC3456',
    title: 'Academic English',
    from: { group: '201', components: ['SEM001'], approval: true },
    waitlist: false,
    choices: [{ group: '203', components: ['SEM003'], slots: [slot(5, 13)] }],
  },
]

await mkdir(out, { recursive: true })
const ctx = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  offline: true,
  viewport,
  reducedMotion: 'reduce',
  colorScheme: 'light',
  args: [
    '--disable-background-networking',
    '--no-proxy-server',
    '--host-resolver-rules=MAP * ~NOTFOUND',
    '--disable-extensions-except=' + dist,
    '--load-extension=' + dist,
  ],
})

try {
  ctx.setDefaultTimeout(6000)
  const errors = []
  const dimensions = []
  await ctx.route('**/*', (route) => {
    const request = route.request()
    if (request.url().startsWith('chrome-extension:')) return route.continue()
    if (request.url() === mock && request.method() === 'GET' && request.isNavigationRequest())
      return route.fulfill({ contentType: 'text/html', body: fixture })
    errors.push('Blocked request: ' + request.url())
    return route.abort()
  })
  const worker = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker'))
  const panel = await ctx.newPage()
  panel.on('pageerror', (error) => errors.push(error.message))
  // Freeze the panel's clock so the countdown is comparable across snapshots.
  await panel.clock.setFixedTime(new Date('2027-01-05T09:12:00+08:00'))
  await panel.goto(new URL('index.html', worker.url()).href)
  const tab = await ctx.newPage()
  await tab.goto(mock)
  await tab.bringToFront()
  const button = (name) => panel.getByRole('button', { name, exact: true }).first()
  const first = panel.getByText(subjects[0].code, { exact: true }).first()
  async function seed(list) {
    await panel.evaluate((state) => chrome.storage.local.set(state), {
      plans: [{ name: 'Plan A', term, subjects: list, finish: 'cart' }],
      index: 0,
      startAt: list.length ? Date.parse('2027-01-05T09:30:00+08:00') : 0,
    })
    await panel.reload()
    await tab.bringToFront()
    await button('Manage plan').waitFor()
    await panel.getByText('MOCK', { exact: true }).first().waitFor()
    if (list.length) await first.waitFor()
  }
  async function capture(name) {
    await panel.mouse.move(1, 1)
    const size = await panel.evaluate(async () => {
      await document.fonts.ready
      window.scrollTo(0, 0)
      const width = Math.max(document.body.scrollWidth, document.documentElement.scrollWidth)
      const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight)
      const theme = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
      return { theme, viewport: innerWidth, width, height, overflowX: Math.max(0, width - innerWidth) }
    })
    dimensions.push({ name, ...size })
    // Chromium paints sticky footers at the original fold in a full-page capture.
    // Keep that viewport for review, then expand vertically to reveal the entire document.
    const original = panel.viewportSize()
    if (size.height > original.height) {
      await panel.screenshot({ path: resolve(out, name + '-viewport.png'), animations: 'disabled' })
      await panel.setViewportSize({ ...original, height: size.height })
    }
    await panel.screenshot({ path: resolve(out, name + '.png'), fullPage: true, animations: 'disabled' })
    if (size.height > original.height) await panel.setViewportSize(original)
  }
  async function screen(name, action) {
    await action.click()
    await button('Back to plan').waitFor()
    await capture(name)
    await button('Back to plan').click()
    await first.waitFor()
  }

  async function checkLongResults(plan) {
    await seed(plan)
    await panel.getByLabel('Find subject').fill('TEST')
    const last = button('TEST1023 group 321')
    await last.waitFor()
    for (const [width, height] of [
      [290, 500],
      [370, 780],
      [540, 1680],
      [720, 1060],
    ]) {
      await panel.setViewportSize({ width, height })
      await panel.locator('main').evaluate((main) => main.scrollTo(0, 0))
      const name = 'results-' + (plan.length ? 'plan-' : 'empty-') + height
      await capture(name)
      const layout = await panel.locator('.results').evaluate((list) => {
        const footer = document.querySelector('footer')?.getBoundingClientRect()
        const edge = footer?.top ?? innerHeight
        const left = list.getBoundingClientRect().left
        return {
          fillsPanel: list.contains(document.elementFromPoint(left + 10, edge - 2)),
          fitsWidth: list.getBoundingClientRect().width >= innerWidth - 60,
          nested: list.scrollHeight > list.clientHeight + 1,
          pageScroll: document.documentElement.scrollHeight > innerHeight + 1,
          footerVisible: !footer || Math.abs(footer.bottom - innerHeight) < 1,
        }
      })
      assert.equal(layout.fitsWidth, true, name + ' should use the available width')
      assert.equal(layout.fillsPanel, true, name + ' should reach the bottom of the available area')
      assert.equal(layout.nested, false, name + ' should not trap scrolling in a second list')
      assert.equal(layout.pageScroll, false, name + ' should not move the toolbar or footer')
      assert.equal(layout.footerVisible, true, name + ' should keep plan actions on screen')
      await last.click({ trial: true })
      await button('Hide').click({ trial: true })
    }
    await button('Hide').click()
    if (plan.length) await first.click({ trial: true })
    await panel.setViewportSize(viewport)
  }

  await seed([])
  await capture('empty')
  await panel.getByLabel('Find subject').fill('COMP')
  await button('COMP2345 group 321').waitFor()
  await capture('results')
  await panel.setViewportSize({ width: 290, height: 660 })
  await capture('results-290')
  await panel.setViewportSize(viewport)
  await button('COMP1234 group 221').click()
  await panel.getByLabel('TUT002').check()
  await capture('classes')
  await panel.setViewportSize({ width: 290, height: 660 })
  await capture('classes-290')
  await panel.setViewportSize(viewport)
  await button('Back to search').click()
  await panel.getByLabel('Find subject').waitFor()
  await seed([subjects[0], subjects[2], subjects[1]])
  await capture('plan')
  await screen('change-edit', panel.locator('.course .details').filter({ hasText: 'ELC3456' }))
  await screen('edit', first)
  await screen('reminder', button('Start reminder'))
  await screen('manage', button('Manage plan'))
  await screen('activity-empty', button('Activity'))
  await panel.setViewportSize({ width: 290, height: 700 })
  await capture('plan-290')
  await panel.setViewportSize(viewport)
  await panel.emulateMedia({ colorScheme: 'dark' })
  await capture('dark-plan')
  await button('Scheduled').click()
  await panel.getByLabel('Start time (HKT)').fill('2027-01-05T09:30:45')
  await capture('dark-scheduled')
  await panel.setViewportSize({ width: 290, height: 500 })
  await capture('dark-scheduled-290')
  await button('Run').click({ trial: true })
  const lastStep = panel.locator('.course .details').last()
  await lastStep.scrollIntoViewIfNeeded()
  await lastStep.click({ trial: true })
  const layout = await panel.locator('main').evaluate((main) => ({
    fits: main.scrollWidth <= main.clientWidth,
    scrolls: main.scrollTop > 0,
    clear:
      main.getBoundingClientRect().bottom <= document.querySelector('footer').getBoundingClientRect().top,
  }))
  assert.deepEqual(layout, { fits: true, scrolls: true, clear: true })
  await panel.locator('main').evaluate((main) => main.scrollTo(0, 0))
  await button('Manual').click()
  await panel.setViewportSize(viewport)
  await screen('dark-edit', first)
  // Exercise a list taller than a 4K desktop side panel without changing the shared fixture.
  await tab.evaluate(() => {
    for (let n = 1000; n < 1024; n++) catalog['TEST' + n] = catalog.COMP2345
  })
  await checkLongResults([])
  await checkLongResults(subjects)
  await tab.reload()
  await panel.emulateMedia({ colorScheme: 'light' })

  // Only the first two subjects are in the synthetic catalogue.
  await seed(subjects.slice(0, 2))
  await button('Run').click()
  await tab.locator('[id="mainForm:selectedSubjectTable"] tbody tr').nth(1).waitFor()
  await panel.getByRole('button', { name: 'Back to plan', disabled: false }).first().waitFor()
  await capture('activity')
  assert.equal(await tab.locator('body').getAttribute('data-unsafe'), null)
  console.table(dimensions)
  console.log('Snapshots saved to', out)
  assert.deepEqual(errors, [])
  assert.ok(
    dimensions.every((d) => !d.overflowX),
    'Horizontal overflow detected',
  )
} finally {
  await ctx.close()
}
