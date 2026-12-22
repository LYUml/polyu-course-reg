// node scripts/ui-benchmark.mjs [git-ref] compares that revision (default HEAD)
// to the working tree. Times cover synchronous UI updates and layout, not paint.
import { execFileSync } from 'node:child_process'
import { extname, relative } from 'node:path'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const base = git('rev-parse', '--verify', '--end-of-options', process.argv[2] ?? 'HEAD').trim()

async function bundle(ref) {
  const result = await build({
    stdin: {
      resolveDir: process.cwd(),
      contents: `
        import { createElement } from 'react'
        import { flushSync } from 'react-dom'
        import { createRoot } from 'react-dom/client'
        import { PlanBlocks } from './src/blocks'
        import { Finder } from './src/finder'
        import './src/style.css'
        window.ui = { createElement, createRoot, flushSync, PlanBlocks, Finder }
      `,
    },
    define: { 'process.env.NODE_ENV': '"production"', 'chrome.runtime.onMessage': 'window.events' },
    bundle: true,
    minify: true,
    write: false,
    outfile: 'ui.js',
    plugins: [
      {
        name: 'offline-ui',
        setup(builder) {
          // Never load the extension bridge, including when testing older sources.
          builder.onLoad({ filter: /[\\/]src[\\/]bridge\.ts$/ }, () => ({
            contents: 'export const lookup = async () => window.catalog',
          }))
          if (ref)
            builder.onLoad({ filter: /[\\/]src[\\/][^\\/]+\.(tsx?|css)$/ }, ({ path }) => ({
              contents: git('show', ref + ':' + relative(process.cwd(), path).replaceAll('\\', '/')),
              loader: extname(path).slice(1),
            }))
        },
      },
    ],
  })
  return result.outputFiles
}

async function measure() {
  const { createElement, createRoot, flushSync, PlanBlocks, Finder } = window.ui
  window.events = { addListener() {}, removeListener() {} }
  const host = document.getElementById('root')
  const root = createRoot(host)
  const render = (component, props) => flushSync(() => root.render(createElement(component, props)))
  const rows = []
  function time(name, change, check) {
    const samples = []
    for (let i = 0; i < 48; i++) {
      const start = performance.now()
      flushSync(() => change(i))
      void host.offsetHeight
      const elapsed = performance.now() - start
      if (!check(i)) throw Error('Unexpected result for ' + name)
      if (i >= 8) samples.push(elapsed)
    }
    samples.sort((a, b) => a - b)
    const mid = samples.length / 2
    rows.push({ name, medianMs: +((samples[mid - 1] + samples[mid]) / 2).toFixed(2) })
  }
  const subjects = Array.from({ length: 64 }, (_, i) => ({
    id: String(i),
    code: 'COMP' + (1000 + i),
    title: 'Sample subject ' + i,
    waitlist: false,
    choices: Array.from({ length: 3 }, (_, j) => ({
      group: String(201 + j),
      components: ['LEC001', 'TUT001'],
      slots: [
        { day: 1, start: 540, end: 600 },
        { day: 2, start: 660, end: 720 },
      ],
    })),
  }))
  // Supply fresh parent callbacks and registration map on every plan change.
  function showPlan(list) {
    root.render(
      createElement(PlanBlocks, {
        subjects: list,
        verified: new Map(),
        can: true,
        live: false,
        open() {},
        start() {},
        remove() {},
        move(from, to) {
          const next = list.slice()
          next.splice(to, 0, ...next.splice(from, 1))
          showPlan(next)
        },
      }),
    )
  }
  for (const count of [5, 64]) {
    flushSync(() => showPlan(subjects.slice(0, count)))
    const first = host.querySelector('.course')
    const [up, down] = first.querySelectorAll('.blockOrder button')
    time(
      'Adjacent reorder, ' + count + ' steps',
      (i) => (i % 2 ? up : down).click(),
      (i) => (host.querySelector('.course') === first) === (i % 2 === 1),
    )
    const remove = first.querySelector('.blockDismiss button')
    time(
      'Remove / cancel, ' + count + ' steps',
      (i) => (i % 2 ? first.querySelector('.blockConfirm button') : remove).click(),
      (i) => !!first.querySelector('.blockConfirm') === (i % 2 === 0),
    )
  }
  window.catalog = {
    query: 'COMP',
    subjects: Array.from({ length: 120 }, (_, i) => ({
      code: 'COMP' + (i < 100 ? 1000 + i : 2000 + i),
      title: 'Course ' + i,
      groups: [{ group: '201', seats: 5, full: false }],
      waitlist: false,
    })),
  }
  render(Finder, {
    initial: 'COMP',
    plan: { subjects },
    session: { id: 1, mode: 'live', term: '2026-27 Semester 2' },
    onLock() {},
  })
  for (let i = 0; i < 60 && !host.querySelector('.result'); i++)
    await new Promise((resolve) => requestAnimationFrame(resolve))
  if (host.querySelectorAll('.result').length !== 120) throw Error('Incomplete catalog fixture')
  const input = host.querySelector('#findCode')
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
  time(
    'Filter cached subjects, 100–120 rows',
    (i) => {
      setValue.call(input, i % 2 ? 'COMP' : 'COMP1')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    },
    (i) => host.querySelectorAll('.result').length === (i % 2 ? 120 : 100),
  )
  return rows
}

const browser = await chromium.launch({ channel: 'chromium', headless: true })
try {
  const rows = []
  for (const ref of [base, undefined]) {
    const page = await browser.newPage({ offline: true, viewport: { width: 370, height: 780 } })
    await page.setContent('<!doctype html><div id="root"></div>')
    for (const file of await bundle(ref)) {
      if (file.path.endsWith('.css')) await page.addStyleTag({ content: file.text })
      else await page.addScriptTag({ content: file.text })
    }
    for (const row of await page.evaluate(measure))
      rows.push({ revision: ref?.slice(0, 8) ?? 'working tree', ...row })
    await page.close()
  }
  console.table(rows)
} finally {
  await browser.close()
}
