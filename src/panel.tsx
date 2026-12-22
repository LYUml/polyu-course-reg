import { useEffect, useState, useMemo, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  Bell,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Settings2,
  FilePlus2,
  Square,
  Trash2,
  Upload,
  X,
  Clock3,
  History,
  CalendarDays,
  CheckCircle2,
  CircleAlert,
} from 'lucide-react'
import { validate, matches, conflicts, confirmsOnRun, type Plan, type Subject } from './plan'
import { disconnected, type Enrolled, type Status } from './site'
import { Editor, Reminder } from './forms'
import { IconBtn, ModeBadge, modeName } from './ui'
import { PlanActions } from './plan-actions'
import { PickClasses } from './finder'
import { current, lookup, run, type Line } from './bridge'
import type { RegistrationWindow } from './registration-window'
import { RunControls, ScheduledLive, Countdown, hkt, type ScheduledRun } from './scheduled-live'
import '@fontsource-variable/public-sans'
import './style.css'
import { PlanBlocks } from './blocks'
import { PlanTransfer, downloadPlan, parsePlanText } from './plan-transfer'

const baseTerm = () => {
  const date = new Date(),
    m = date.getMonth(),
    y = date.getFullYear() - (m < 7 ? 1 : 0)
  return (
    String(y) +
    '-' +
    String(y + 1).slice(-2) +
    ' ' +
    (m < 4 || m === 11 ? 'Semester 2' : m < 7 ? 'Summer Term' : 'Semester 1')
  )
}
const fresh = (term = baseTerm(), name = 'Plan A'): Plan => ({ name, term, subjects: [] })
type Store = { plans: Plan[]; index: number; startAt: number }
type RunInfo = { name: string; mode: string; total: number; startedAt: number; tabId?: number }
type Activity = { run: RunInfo; lines: Line[] }
function rememberActivity(run: RunInfo, lines: Line[]) {
  // Do not put storage writes on the path between clicks. Keep only the most recent run.
  void chrome.storage.session.set({ activity: { run, lines } }).catch(() => {})
}
const descriptions: Record<Status['entry'], [string, string]> = {
  offline: ['Not connected', 'Open eStudent or sign in again. If you’re in a queue, stay on that page.'],
  other: ['Page not recognized', 'Keep this tab open. Follow eStudent instructions.'],
  home: ['Signed in', 'Import a plan or choose a saved one. Check the mode before running.'],
  login: ['Sign in needed', 'Sign in yourself. Your plan stays on this device.'],
  expired: ['Session expired', 'Return to eStudent and sign in again. Check the cart before resuming.'],
  queue: ['In the queue', 'Stay in this tab. Do not refresh. We’ll alert you when a known page returns.'],
  closed: ['Access unavailable', 'Check your assigned time and the official entry point.'],
  semester: ['Select semester', 'Run uses the semester saved in your plan.'],
  search: ['Basic search ready', ''],
  components: ['Choose classes', ''],
  preview: ['Review in eStudent', 'Verify each group and waitlist decision before you confirm.'],
  mockComplete: [
    'Mock completed',
    'eStudent completed the rehearsal. Your official timetable is unchanged.',
  ],
  liveReceipt: ['Official results', 'Keep the reference number and check your registered subjects.'],
}
function PlanTools({
  plan,
  count,
  update,
  add,
  remove,
  fail,
}: {
  plan: Plan
  count: number
  update: (p: Plan) => void
  add: (p: Plan) => void
  remove: () => void
  fail: (s: string) => void
}) {
  const [name, setName] = useState(plan.name),
    [term, setTerm] = useState(plan.term),
    [finish, setFinish] = useState<NonNullable<Plan['finish']>>(plan.finish ?? 'preview'),
    [onUnavailable, setPolicy] = useState<NonNullable<Plan['onUnavailable']>>(
      plan.onUnavailable ?? 'continue',
    ),
    [asking, ask] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const options = new Set([plan.term, baseTerm()])
  for (let y = new Date().getFullYear() - 2; y <= new Date().getFullYear() + 3; y++)
    for (const suffix of ['Semester 1', 'Semester 2', 'Summer Term'])
      options.add(y + '-' + String(y + 1).slice(-2) + ' ' + suffix)
  const next = { ...plan, name: name.trim(), term, onUnavailable, finish }
  function download() {
    try {
      downloadPlan(plan)
    } catch (e) {
      fail((e as Error).message)
    }
  }
  async function upload(file?: File) {
    if (!file) return
    try {
      if (file.size > 500000) throw new Error('Choose a plan under 500 KB.')
      const p = parsePlanText(await file.text(), term)
      add({ ...p, finish: p.finish ?? 'preview' })
    } catch (e) {
      fail((e as Error).message)
    }
  }
  return (
    <div className="form">
      <label>
        Plan name
        <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      </label>
      <label>
        Academic term
        <select value={term} onChange={(e) => setTerm(e.target.value)}>
          {[...options].sort().map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </label>
      <label>
        If no choice is available for an addition
        <select
          value={onUnavailable}
          onChange={(e) => setPolicy(e.target.value === 'pause' ? 'pause' : 'continue')}
        >
          <option value="continue">Skip it and continue</option>
          <option value="pause">Pause the plan</option>
        </select>
      </label>
      <p>
        Backups run in order. An unavailable class change always pauses the plan so you can check your
        timetable.
      </p>
      <label>
        After all steps match
        <select value={finish} onChange={(e) => setFinish(e.target.value as NonNullable<Plan['finish']>)}>
          <option value="preview">Confirm exact matches</option>
          <option value="review">Review in eStudent</option>
          <option value="cart">Stop at the cart</option>
        </select>
      </label>
      <button className="primary" disabled={!!validate(next).length} onClick={() => update(next)}>
        <Check /> Save changes
      </button>
      <div className="group">
        <button
          onClick={() =>
            add(fresh(term, 'Plan ' + (count < 26 ? String.fromCharCode(65 + count) : count + 1)))
          }
        >
          <FilePlus2 /> New plan
        </button>
        <button onClick={() => add({ ...plan, name: plan.name.slice(0, 73) + ' copy' })}>
          <Copy /> Duplicate saved plan
        </button>
        <button onClick={() => input.current?.click()}>
          <Upload /> Import plan JSON
        </button>
        <input
          hidden
          type="file"
          accept=".json"
          ref={input}
          onChange={(e) => {
            void upload(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button onClick={download}>
          <Download /> Export saved plan
        </button>
        <button className="danger" onClick={() => (asking ? remove() : ask(true))}>
          <Trash2 /> {asking ? 'Confirm delete from this device' : 'Delete plan'}
        </button>
      </div>
      <p>Plans stay in this Chrome profile. Export a copy before removing the extension.</p>
    </div>
  )
}
function App({ initial, activity }: { initial: Store; activity?: Activity }) {
  const [store, setStore] = useState(initial),
    [page, setPage] = useState<Status>(disconnected),
    [tab, setTab] = useState(0)
  const [screen, go] = useState<'list' | 'edit' | 'reminder' | 'tools' | 'activity'>('list')
  const [draft, edit] = useState<Subject>()
  const [query, setQuery] = useState('')
  // A request from the editor is consumed once. Resuming after a queue or tab
  // switch must not replay it.
  useEffect(() => {
    if (query) setQuery('')
  }, [query])
  const [searching, setSearching] = useState(false)
  const [receipt, setReceipt] = useState('')
  const latest = useRef(store)
  latest.current = store
  const [error, fail] = useState(''),
    [lines, log] = useState<Line[]>(activity?.lines ?? []),
    [running, busy] = useState(false)
  const [imported, setImported] = useState(0)
  const ctrl = useRef<AbortController | null>(null)
  const { plans, index, startAt } = store,
    plan = plans[index],
    subjects = plan.subjects
  const warnings = useMemo(() => conflicts(subjects), [subjects])
  const [registrations, setRegistrations] = useState<Enrolled[]>([])
  const hasChanges = useMemo(() => subjects.some((s) => s.from), [subjects])
  const verified = useMemo(() => {
    const found = new Map<string, number>()
    if (!registrations.length || !hasChanges) return found
    for (const s of subjects) {
      if (!s.from) continue
      const code = s.code.toUpperCase()
      const current = registrations.find((r) => r.code === code)
      if (!current) continue
      const n = s.choices.findIndex((c) => matches(c, current.group, current.components))
      if (n >= 0) found.set(s.id, n)
    }
    return found
  }, [subjects, registrations, hasChanges])
  const [lastRun, setLastRun] = useState<RunInfo>(
    activity?.run ?? { name: '', mode: '', total: 0, startedAt: 0 },
  )
  const [persistence, setPersistence] = useState<'saved' | 'saving' | 'error'>('saved')
  const saves = useRef(0)
  const missing = useMemo(() => subjects.filter((s) => !s.choices[0].slots?.length).length, [subjects])
  const pickerSession = useMemo(
    () => ({ id: tab, term: plan.term, mode: page.mode }),
    [tab, plan.term, page.mode],
  )
  const [title, desc] = descriptions[page.entry]
  const mismatch = page.entry !== 'semester' && !!page.term && page.term !== plan.term
  const can =
    !!tab && page.entry === 'search' && !!page.term && !mismatch && page.mode !== 'none' && !running
  const live = page.mode === 'live'
  const [homeMode, setHomeMode] = useState<'mock' | 'live'>('mock')
  const chooseMode = page.entry === 'home' || page.checklist
  const launch = chooseMode || (page.entry === 'semester' && page.mode !== 'none')
  const canRun =
    can ||
    ((launch || (page.entry === 'components' && !mismatch && !!page.term)) &&
      !!tab &&
      !running &&
      !!plan.term)
  const targetMode = chooseMode ? homeMode : page.mode
  const preview = plan.finish !== 'cart'
  const confirmMode = targetMode !== 'none' && confirmsOnRun(plan) ? targetMode : undefined
  const [lastPeriod, setPeriod] = useState<RegistrationWindow>()
  const period = page.checklist ? page.period : lastPeriod
  const [scheduled, schedule] = useState<ScheduledRun>()
  const [timedStart, setTimedStart] = useState(false)
  useEffect(() => {
    setPeriod(undefined)
    setHomeMode('mock')
    setTimedStart(false)
  }, [tab])
  useEffect(() => {
    if (page.entry === 'login' || page.entry === 'expired') {
      setPeriod(undefined)
      setHomeMode('mock')
      setTimedStart(false)
    }
    if (page.checklist) setPeriod(page.period)
  }, [tab, page])
  const blocked = searching || !!warnings.length || persistence !== 'saved'
  const runDisabled = !canRun || blocked
  const mockRun = lastRun.mode === 'Mock cart' || lastRun.mode === 'Scheduled Mock'
  // Link manual confirmation only to a preview we actually observed in this tab.
  const manualPreview = useRef<RunInfo | null>(null)
  useEffect(() => {
    if (running || lines[0]?.type !== 'preview' || !mockRun || lastRun.tabId !== tab) {
      manualPreview.current = null
      return
    }
    if (page.entry === 'preview' && page.mode === 'mock') {
      manualPreview.current = lastRun
      return
    }
    if (page.entry === 'mockComplete' && manualPreview.current === lastRun) {
      const receipt: Line = {
        code: lastRun.name,
        type: 'mockComplete',
        ms: Math.max(lines[0].ms, Date.now() - lastRun.startedAt),
        text: 'Mock completed after confirmation in eStudent.',
      }
      const updated = [receipt, ...lines]
      log(updated)
      rememberActivity(lastRun, updated)
    }
    manualPreview.current = null
  }, [running, lines, page, tab, lastRun])
  useEffect(() => {
    setRegistrations((prev) => (prev.length ? [] : prev))
    if (!can || !hasChanges || screen !== 'list') return
    let active = true
    const read = () =>
      lookup({ id: tab, mode: page.mode, term: plan.term }, { op: 'enrolled' }).then(
        (rows) => {
          if (active) setRegistrations(rows)
        },
        () => {
          if (active) setRegistrations([])
        },
      )
    void read()
    return () => {
      active = false
    }
  }, [tab, plan, can, page, screen, hasChanges])
  function back() {
    go('list')
    fail('')
    setImported(0)
  }
  async function readTime() {
    try {
      const r = await chrome.tabs.sendMessage(tab, { kind: 'checklist' }, { frameId: 0 })
      if (!r?.data) return fail(r?.message || 'Open Personal Checklist first.')
      if (r.data.term !== plan.term)
        return fail('Checklist shows ' + r.data.term + '. Check the plan term first.')
      if (r.data.startAt <= Date.now()) return fail('This start time has already passed.')
      setImported(r.data.startAt)
      fail('')
      go('reminder')
    } catch {
      fail('Check the active eStudent tab.')
    }
  }
  function save(next: Store) {
    setQuery('')
    setReceipt('')
    setStore(next)
    back()
    const id = ++saves.current
    setPersistence('saving')
    void chrome.storage.local.set(next).then(
      () => {
        if (saves.current === id) setPersistence('saved')
      },
      () => {
        if (saves.current !== id) return
        setPersistence('error')
        fail('Could not save locally. Export the plan before closing.')
      },
    )
  }
  function replace(p: Plan) {
    const err = validate(p)
    if (err.length) return fail(err[0])
    save({ ...store, plans: plans.map((x, i) => (i === index ? p : x)) })
  }
  function add(p: Plan) {
    if (plans.length >= 30) return fail('Export and remove a plan first. Maximum 30.')
    let name = p.name,
      n = 1
    while (plans.some((x) => x.name === name)) name = p.name.slice(0, 73) + ' (' + ++n + ')'
    save({ ...store, plans: [...plans, { ...p, name }], index: plans.length })
  }
  function move(from: number, to: number) {
    const list = subjects.slice()
    const [step] = list.splice(from, 1)
    list.splice(to, 0, step)
    replace({ ...plan, subjects: list })
  }
  function open(s: Subject) {
    edit(s)
    go('edit')
    fail('')
  }
  async function saveClasses(p: Plan) {
    if (latest.current !== store) throw new Error('Plan changed. Open the group again.')
    const next = { ...store, plans: plans.map((x, i) => (i === index ? p : x)) }
    await chrome.storage.local.set(next)
    if (latest.current !== store) return
    saves.current++
    setPersistence('saved')
    setQuery('')
    setStore(next)
    const changed = p.subjects.find((s) => !plan.subjects.includes(s))
    setReceipt(changed ? changed.code + ' saved to ' + p.name : '')
    back()
  }
  useEffect(() => {
    if (!receipt) return
    const timer = setTimeout(() => setReceipt(''), 4000)
    return () => clearTimeout(timer)
  }, [receipt])
  useEffect(() => {
    let generation = 0
    const sync = async () => {
      const stamp = ++generation
      try {
        const value = await current()
        if (stamp === generation) {
          setTab(value.id)
          setPage(value.page)
        }
      } catch {
        if (stamp === generation) setPage(disconnected)
      }
    }
    const changed = () => {
      ctrl.current?.abort()
      void sync()
    }
    const loaded = (id: number, info: { status?: string }, t: chrome.tabs.Tab) => {
      if (t.active && info.status === 'complete') void sync()
    }
    const event = (m: { kind: string }, s: chrome.runtime.MessageSender) => {
      if (m.kind === 'entry' && s.tab?.active) void sync()
    }
    void sync()
    chrome.tabs.onActivated.addListener(changed)
    chrome.tabs.onUpdated.addListener(loaded)
    chrome.runtime.onMessage.addListener(event)
    return () => {
      chrome.tabs.onActivated.removeListener(changed)
      chrome.tabs.onUpdated.removeListener(loaded)
      chrome.runtime.onMessage.removeListener(event)
    }
  }, [])
  async function start(single?: Subject, confirm?: 'mock' | 'live', timedPage?: Status) {
    if (ctrl.current) return
    const timed = timedPage && scheduled
    if (timed) {
      schedule(undefined)
      if (timed.tab !== tab || timed.plan !== plan || timed.index !== index || blocked)
        return fail('Schedule cancelled. Check the active plan and tab.')
    } else {
      if (scheduled || !canRun || searching || !subjects.length || persistence !== 'saved') return
      if (!single && runDisabled) return
      if (confirm && (single || confirm !== confirmMode)) return
    }
    const chosen = single ? [single] : subjects
    const details = {
      name: plan.name,
      tabId: tab,
      mode: single
        ? 'Fill only'
        : timed
          ? 'Scheduled ' + modeName[timed.mode]
          : modeName[targetMode] + ' cart',
      total: chosen.length,
      startedAt: Date.now(),
    }
    setLastRun(details)
    // If the panel closes mid-run, the prior run's outcome must not look current.
    rememberActivity(details, [
      {
        code: plan.name,
        type: 'stop',
        ms: 0,
        text: 'No final status was recorded. Check eStudent before starting again.',
      },
    ])
    const events: Line[] = []
    function record(line: Line) {
      events.push(line)
      log((prev) => [line, ...prev])
    }
    setReceipt('')
    setQuery('')
    const job = new AbortController()
    ctrl.current = job
    busy(true)
    fail('')
    log([])
    go('activity')
    try {
      await run(
        tab,
        timedPage ?? page,
        { ...plan, subjects: chosen, finish: preview ? 'preview' : 'cart' },
        job.signal,
        record,
        single ? 'select' : 'cart',
        timed?.mode ?? homeMode,
        confirm,
        !!timed,
      )
    } catch (e) {
      record({
        code: plan.name,
        type: 'stop',
        ms: Date.now() - details.startedAt,
        text: (e as Error).message,
      })
    } finally {
      rememberActivity(details, events.reverse())
      ctrl.current = null
      busy(false)
    }
  }
  const finder =
    can ||
    (!!tab && !!page.term && !mismatch && page.entry === 'components' && page.mode !== 'none' && !running)
  const Picker = page.entry === 'components' ? PickClasses : PlanActions
  const completed = lines.filter((x) => x.type === 'done').length
  const matched = lines.filter((x) => x.type === 'matched').length
  const skipped = lines.filter((x) => x.type === 'skip').length
  const processed = completed + skipped + matched

  function activityTitle() {
    if (running) return 'Running · ' + Math.min(processed + 1, lastRun.total) + ' of ' + lastRun.total
    if (!lines.length) return 'No runs yet'
    switch (lines[0].type) {
      case 'mockComplete':
        return 'Mock completed'
      case 'liveReceipt':
        return 'Official receipt found'
      case 'reviewReceipt':
        return 'Check Official results'
      case 'preview':
        return 'Preview ready'
      case 'stop':
        return 'Paused for review'
      default:
        return skipped ? 'Review skipped subjects' : 'Run finished'
    }
  }

  function outcome() {
    switch (lines[0].type) {
      case 'mockComplete':
        return 'Rehearsal only. Your official timetable is unchanged.'
      case 'liveReceipt':
        return 'Registered classes match this run. Save your reference number in eStudent.'
      case 'reviewReceipt':
        return 'Reference found. Verify your registrations and waitlist in eStudent.'
      case 'stop':
        if (lines[0].text.startsWith('Confirmation stopped.')) {
          if (page.entry === 'mockComplete' && mockRun && tab === lastRun.tabId)
            return 'Auto-confirm paused. eStudent now shows a completed Mock exercise.'
          return 'Auto-confirm paused at Preview. Check the reason below before continuing.'
        }
        break
      case 'preview':
        if (page.entry === 'preview' && tab === lastRun.tabId)
          return 'Not submitted. Review and confirm in eStudent.'
        if (page.entry === 'mockComplete' && mockRun && tab === lastRun.tabId)
          return 'The current page shows a completed Mock exercise.'
        return 'This run opened Preview. Check the outcome in eStudent.'
    }
    if (lines.some((x) => x.type === 'liveConfirm'))
      return 'No verified receipt. Check eStudent before running again.'
    if (lines.some((x) => x.type === 'mockConfirm'))
      return 'No completion receipt. Check eStudent before retrying.'
    if (lastRun.mode === 'Fill only') return 'Review your selection in eStudent. The cart was not changed.'
    return 'Review the current cart and registration status in eStudent.'
  }

  function runScope() {
    if (!canRun) return 'Check the page and academic term.'
    if (warnings.length) return 'Resolve timetable conflicts first.'
    if (persistence === 'error') return 'Save this plan before running.'
    if (searching) return 'Waiting for eStudent…'
    if (persistence === 'saving') return 'Saving your plan…'
    const label =
      modeName[targetMode] + ' · ' + subjects.length + (subjects.length === 1 ? ' step' : ' steps')
    if (confirmMode === 'live')
      return (
        label +
        ' · Auto-submit to eStudent' +
        (subjects.some((s) => s.waitlist) ? ' · Waitlist allowed' : '')
      )
    if (confirmMode === 'mock') return label + ' · Auto-confirm rehearsal'
    return label + (preview ? ' · Preview, then you confirm' : ' · Stops at cart')
  }
  if (scheduled)
    return (
      <ScheduledLive
        request={scheduled}
        page={page}
        tab={tab}
        launch={(ready) =>
          void start(undefined, confirmsOnRun(scheduled.plan) ? scheduled.mode : undefined, ready)
        }
        cancel={(reason) => {
          schedule(undefined)
          fail(reason ?? '')
        }}
      />
    )
  return (
    <>
      <header>
        {screen === 'list' ? (
          <>
            <div className="plan">
              <div className="picker">
                <h2>{plan.name}</h2>
                <ChevronDown />
                <select
                  aria-label="Choose plan"
                  value={index}
                  onChange={(e) =>
                    e.target.value === 'new'
                      ? go('tools')
                      : save({ ...store, index: Number(e.target.value) })
                  }
                >
                  {plans.map((p, i) => (
                    <option key={i} value={i}>
                      {p.name}
                    </option>
                  ))}
                  <option value="new">Manage plans…</option>
                </select>
              </div>

              <button className="term" onClick={() => go('tools')}>
                {plan.term.replace(' Semester ', '  ·  Semester ')}
              </button>
            </div>
            <div className="spacer" />
            <nav aria-label="Plan tools">
              <button aria-label="Start reminder" onClick={() => go('reminder')}>
                <Bell />
                Reminder
              </button>
              <button onClick={() => go('activity')}>
                <History />
                Activity
              </button>
              <button aria-label="Manage plan" onClick={() => go('tools')}>
                <Settings2 />
                Manage
              </button>
            </nav>
          </>
        ) : (
          <>
            <IconBtn label="Back to plan" disabled={running} onClick={back}>
              <ArrowLeft />
            </IconBtn>
            <h2>
              {
                {
                  edit: 'Edit subject',
                  tools: 'Manage plan',
                  activity: 'Activity',
                  reminder: 'Start reminder',
                }[screen]
              }
            </h2>
          </>
        )}
      </header>
      <main key={screen}>
        {error && (
          <button className="warn" onClick={() => fail('')}>
            {error}
            <X />
          </button>
        )}
        {screen === 'reminder' && (
          <Reminder
            key={imported}
            readTime={page.checklist ? readTime : undefined}
            start={imported || startAt}
            imported={imported}
            save={(t) => save({ ...store, startAt: t })}
          />
        )}
        {screen === 'tools' && (
          <PlanTools
            plan={plan}
            count={plans.length}
            fail={fail}
            add={add}
            update={(p) =>
              plans.some((x, i) => i !== index && x.name === p.name)
                ? fail('Choose a unique name.')
                : replace(p)
            }
            remove={() =>
              save({
                ...store,
                plans: plans.length === 1 ? [fresh(plan.term)] : plans.filter((_, i) => index !== i),
                index: 0,
              })
            }
          />
        )}
        {screen === 'edit' && draft && (
          <Editor
            initial={draft}
            plan={plan}
            save={(s) =>
              replace({
                ...plan,
                subjects: subjects.map((x) => (x.id === s.id ? s : x)),
              })
            }
            remove={() => replace({ ...plan, subjects: subjects.filter((s) => s.id !== draft.id) })}
            find={
              can
                ? () => {
                    setQuery(draft.code)
                    back()
                  }
                : undefined
            }
          />
        )}
        {screen === 'activity' && (
          <>
            <section className="run">
              <div className="row">
                <h3>{activityTitle()} </h3>
                <div className="spacer" />
                {running ? (
                  <button className="secondary danger" onClick={() => ctrl.current?.abort()}>
                    <Square /> Stop
                  </button>
                ) : (
                  !!lines.length && <span className="duration">{(lines[0].ms / 1000).toFixed(3)} s</span>
                )}
              </div>
              <p>
                {running || lines.length
                  ? lastRun.name +
                    ' · ' +
                    lastRun.mode +
                    ' · ' +
                    completed +
                    ' prepared' +
                    (matched ? ' · ' + matched + ' already matched' : '') +
                    (skipped ? ' · ' + skipped + ' skipped' : '')
                  : 'Run a saved plan to see each step and its elapsed time.'}
              </p>
              {!running && !!lines.length && <p>{outcome()}</p>}
              {lastRun.startedAt > 0 && <p>Started {hkt(lastRun.startedAt)} HKT</p>}
            </section>
            <div className="timeline" aria-live="polite">
              {lines.map((x, i) => (
                <div className={'log ' + x.type} key={lines.length - i}>
                  <span className="point">
                    {x.type === 'done' ||
                    x.type === 'matched' ||
                    x.type === 'preview' ||
                    x.type === 'mockComplete' ||
                    x.type === 'liveReceipt' ? (
                      <CheckCircle2 />
                    ) : x.type === 'active' || x.type === 'mockConfirm' || x.type === 'liveConfirm' ? (
                      <i />
                    ) : (
                      <CircleAlert />
                    )}
                  </span>
                  <div className="event">
                    <div className="row">
                      <b>{x.code}</b>
                      <div className="spacer" />
                      <small>+{x.ms} ms</small>
                    </div>
                    {x.text}
                  </div>
                </div>
              ))}
            </div>
            {!running && (
              <button className="secondary" onClick={back}>
                Back to plan
              </button>
            )}
          </>
        )}
        {screen === 'list' && (
          <>
            <div className={'status ' + page.entry}>
              <div className="row">
                {['queue', 'expired', 'closed', 'login'].includes(page.entry) ? (
                  <CircleAlert />
                ) : page.entry === 'search' ||
                  page.entry === 'mockComplete' ||
                  page.entry === 'liveReceipt' ? (
                  <CheckCircle2 />
                ) : (
                  <span className="dot" />
                )}
                <span>{page.checklist ? 'Personal Checklist' : title}</span>
                <div className="spacer" />
                {chooseMode ? (
                  <div className="actionTabs launchMode" role="group" aria-label="Registration mode">
                    {(['mock', 'live'] as const).map((mode) => (
                      <button
                        key={mode}
                        className={mode}
                        aria-pressed={homeMode === mode}
                        onClick={() => setHomeMode(mode)}
                      >
                        {modeName[mode]}
                      </button>
                    ))}
                  </div>
                ) : (
                  <ModeBadge mode={page.mode} />
                )}
              </div>
              {page.checklist &&
                timedStart &&
                targetMode === 'live' &&
                period &&
                period.term !== plan.term && (
                  <p>Select {plan.term} in Checklist to fill in its opening time.</p>
                )}
              {!page.checklist && desc && <p>{desc}</p>}
              {mismatch && (
                <button className="warn" onClick={() => go('tools')}>
                  Page shows {page.term}. Change plan term <ChevronRight />
                </button>
              )}
            </div>
            {page.entry !== 'components' && page.entry !== 'preview' && (
              <PlanTransfer
                plan={plan}
                add={(p) => add({ ...p, finish: p.finish ?? 'preview' })}
                fail={fail}
              />
            )}
            {!!startAt && (
              <button className="clock" onClick={() => go('reminder')}>
                <Clock3 />
                {hkt(startAt)} HKT
                <div className="spacer" />
                <b>
                  <Countdown start={startAt} />
                </b>
                <ChevronRight />
              </button>
            )}
            {receipt && can && (
              <p className="receipt" role="status">
                <Check /> {receipt}
              </p>
            )}
            {finder && (
              <Picker
                key={[tab, index, plan.term, page.mode].join('|')}
                session={pickerSession}
                plan={plan}
                initial={query}
                onSave={saveClasses}
                resume={
                  canRun && !warnings.length && persistence === 'saved' && !searching
                    ? () => void start()
                    : undefined
                }
                onLock={setSearching}
              />
            )}
            {!subjects.length ? (
              !finder &&
              page.entry === 'offline' && (
                <section className="empty">
                  <h3>Choose your first subject</h3>
                  <p>
                    Open Mock Subject Registration and select your semester. Courses and groups appear here
                    from Basic Search.
                  </p>
                </section>
              )
            ) : (
              <>
                <div className="row legend">
                  <h3>Plan steps</h3>
                  <div className="spacer" />
                  <span role="status">
                    {persistence === 'error'
                      ? 'Not saved'
                      : persistence === 'saving'
                        ? 'Saving…'
                        : subjects.length === 1
                          ? 'Saved'
                          : 'Saved · Drag to reorder'}
                  </span>
                </div>
                <PlanBlocks
                  subjects={subjects}
                  verified={verified}
                  open={open}
                  move={move}
                  live={live && page.entry === 'search'}
                  can={can && !searching && persistence === 'saved'}
                  start={(subject) => void start(subject)}
                  remove={(s) => replace({ ...plan, subjects: subjects.filter((x) => x.id !== s.id) })}
                />
                {warnings.map((x, i) => (
                  <p key={i} className="warn">
                    {x}
                  </p>
                ))}
                <details className="note">
                  <summary>
                    <CalendarDays />
                    {missing
                      ? 'Times missing for ' + missing + (missing === 1 ? ' subject' : ' subjects')
                      : warnings.length
                        ? 'Review time conflicts'
                        : 'Primary choices checked'}
                    <ChevronDown />
                  </summary>
                  <p>
                    {missing > 0 && 'Select classes in Mock to include class times. '}Only first choices in
                    this plan are compared. Check your existing timetable separately.
                  </p>
                </details>
              </>
            )}
          </>
        )}
      </main>
      {screen === 'list' &&
        subjects.length > 0 &&
        targetMode !== 'none' &&
        (page.entry === 'search' || launch) && (
          <RunControls
            key={[tab, index, plan.term].join('|')}
            mode={targetMode}
            timed={timedStart}
            setTimed={setTimedStart}
            disabled={runDisabled}
            scope={runScope()}
            suggestedTime={targetMode === 'live' && period?.term === plan.term ? period.startAt : undefined}
            onRun={(runAt) => {
              if (runDisabled || ctrl.current) return
              if (runAt === undefined) void start(undefined, confirmMode)
              else schedule({ plan, index, tab, mode: targetMode, runAt })
            }}
          />
        )}
    </>
  )
}
async function mount() {
  const [{ plans, index, startAt }, session] = await Promise.all([
    chrome.storage.local.get(['plans', 'index', 'startAt']),
    chrome.storage.session.get('activity').catch(() => ({ activity: undefined })),
  ])
  const ok = Array.isArray(plans) && plans.length > 0 && plans.every((p) => !validate(p).length)
  const initial: Store = {
    plans: ok ? plans : [fresh()],
    index: ok && typeof index === 'number' && Number.isInteger(index) && plans[index] ? index : 0,
    startAt: typeof startAt === 'number' ? startAt : 0,
  }
  createRoot(document.getElementById('root')!).render(
    <App initial={initial} activity={session.activity as Activity | undefined} />,
  )
}
mount().catch(() => {
  document.body.textContent = 'Could not open local plans. Reopen the extension.'
})
