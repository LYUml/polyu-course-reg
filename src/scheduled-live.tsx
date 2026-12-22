import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Clock3, Play, X } from 'lucide-react'
import { current } from './bridge'
import { PlanSummary } from './plan-transfer'
import { confirmsOnRun, type Plan } from './plan'
import { atOpening } from './registration-window'
import type { Status } from './site'
import { ModeBadge } from './ui'

export const hkt = (t: number, seconds = false) =>
  new Date(t).toLocaleString('en-GB', {
    timeZone: 'Asia/Hong_Kong',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: seconds ? '2-digit' : undefined,
  })

// datetime-local has no zone. Use Hong Kong wall time even when travelling.
const inputHkt = (timestamp: number) => new Date(timestamp + 8 * 3600_000).toISOString().slice(0, 19)

export function Countdown({ start }: { start: number }) {
  const [now, time] = useState(Date.now)
  useEffect(() => {
    const i = setInterval(() => time(Date.now()), 1000)
    return () => clearInterval(i)
  }, [])
  const d = Math.max(0, Math.ceil((start - now) / 1000))
  if (!d) return <>Start time reached</>
  return (
    <>
      {d >= 86400 ? Math.floor(d / 86400) + 'd ' : ''}
      {[Math.floor(d / 3600) % 24, Math.floor(d / 60) % 60, d % 60]
        .map((n) => String(n).padStart(2, '0'))
        .join(':')}
    </>
  )
}

type Mode = 'mock' | 'live'

type RunControlsProps = {
  mode: Mode
  timed: boolean
  setTimed: (timed: boolean) => void
  suggestedTime?: number
  disabled: boolean
  scope: string
  onRun: (runAt?: number) => void
}

export function RunControls({
  mode,
  timed,
  setTimed,
  suggestedTime,
  disabled,
  scope,
  onRun,
}: RunControlsProps) {
  // Keep the trigger selected when switching targets, but never reuse a rehearsal time for Official.
  const [drafts, setDrafts] = useState<Partial<Record<Mode, string>>>({})
  const [invalid, setInvalid] = useState<Mode>()
  const error = invalid === mode
  const input = useRef<HTMLInputElement>(null)
  function run() {
    if (!timed) return onRun()
    const field = input.current
    if (!field) return
    const time = Date.parse(field.value + '+08:00')
    if (!field.validity.valid || !Number.isFinite(time) || time <= Date.now()) {
      setInvalid(mode)
      field.focus()
      return
    }
    setInvalid(undefined)
    onRun(time)
  }
  return (
    <footer>
      <div className="actionTabs runTrigger" role="group" aria-label="Start mode">
        <button
          aria-pressed={!timed}
          onClick={() => {
            setTimed(false)
            setInvalid(undefined)
          }}
        >
          <Play aria-hidden /> Manual
        </button>
        <button aria-pressed={timed} onClick={() => setTimed(true)}>
          <Clock3 aria-hidden /> Scheduled
        </button>
      </div>
      {timed && (
        <div className="startEditor">
          <label htmlFor="run-start">Start time (HKT)</label>
          <input
            key={mode}
            id="run-start"
            ref={input}
            type="datetime-local"
            step="1"
            required
            defaultValue={
              drafts[mode] ?? (suggestedTime && suggestedTime > Date.now() ? inputHkt(suggestedTime) : '')
            }
            aria-invalid={error}
            aria-describedby={error ? 'time-error' : undefined}
            onInput={(e) => {
              setInvalid(undefined)
              setDrafts({ ...drafts, [mode]: e.currentTarget.value })
            }}
          />
          {error && (
            <p className="fieldError" id="time-error" role="alert">
              Choose a future date and time in Hong Kong.
            </p>
          )}
        </div>
      )}
      <button className="primary" disabled={disabled} onClick={run} aria-describedby="run-scope">
        <Play fill="currentColor" aria-hidden /> Run
      </button>
      <small id="run-scope">{scope}</small>
    </footer>
  )
}

// Only the panel that received Run may start this snapshot. Never persist it.
export type ScheduledRun = { tab: number; mode: Mode; runAt: number; plan: Plan; index: number }
type Props = {
  request: ScheduledRun
  page: Status
  tab: number
  launch: (page: Status) => void
  cancel: (reason?: string) => void
}

function validEntry(page: Status, { mode, plan }: ScheduledRun) {
  if (page.entry === 'home' || page.checklist) return true
  if (page.entry === 'queue') return page.mode === 'none' || page.mode === mode
  return (
    page.mode === mode &&
    (page.entry === 'semester' || (page.entry === 'search' && page.term === plan.term))
  )
}

// Chrome storage can reorder object keys. Array order encodes plan priority.
function canonical(plan: unknown) {
  return JSON.stringify(plan, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, value[key]]),
        )
      : value,
  )
}

export function ScheduledLive({ request, page, tab, launch, cancel }: Props) {
  const { mode, runAt, plan, index } = request
  const consumed = useRef(false)
  const finish =
    plan.finish === 'cart'
      ? 'Stops at the cart.'
      : !confirmsOnRun(plan)
        ? 'Stops at Preview for your review.'
        : mode === 'live'
          ? 'Submits real changes after checking every step.'
          : 'Confirms in Mock only.'
  function stop(reason?: string) {
    if (consumed.current) return
    consumed.current = true
    cancel(reason)
  }

  const checkEntry = useEffectEvent(() => {
    if (tab !== request.tab || !validEntry(page, request))
      stop('Schedule cancelled. Check your eStudent tab, sign-in and registration mode.')
  })
  useEffect(() => checkEntry(), [page, tab])

  const changed = useEffectEvent(() =>
    stop('Schedule cancelled. Review the updated plan before scheduling again.'),
  )
  const fire = useEffectEvent(async () => {
    if (consumed.current) return
    try {
      const [active, saved] = await Promise.all([current(), chrome.storage.local.get(['index', 'plans'])])
      if (consumed.current) return
      if (active.id !== request.tab || !validEntry(active.page, request))
        return stop('Schedule cancelled. Check the active eStudent page and your sign-in.')
      if (
        (saved.index ?? 0) !== index ||
        !Array.isArray(saved.plans) ||
        canonical(saved.plans[index]) !== canonical(plan)
      )
        return changed()
      const now = Date.now()
      if (now < runAt || now - runAt >= 60_000)
        return stop('Scheduled start missed. Check eStudent and start manually.')
      consumed.current = true
      launch(active.page)
    } catch {
      stop('Could not verify the scheduled plan and tab. Check eStudent.')
    }
  })
  useEffect(() => {
    const edits = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === 'local' && (changes.index || changes.plans)) changed()
    }
    chrome.storage.onChanged.addListener(edits)
    const clear = atOpening(runAt, () => void fire())
    return () => {
      chrome.storage.onChanged.removeListener(edits)
      clear()
    }
  }, [runAt])

  return (
    <>
      <header>
        <h2>Scheduled run</h2>
        <div className="spacer" />
        <ModeBadge mode={mode} />
      </header>
      <main className="scheduled">
        <section>
          <div className="row">
            <Clock3 /> {hkt(runAt, true)} HKT
          </div>
          <div className="remaining" role="timer">
            <Countdown start={runAt} />
          </div>
          <p>
            {page.entry === 'queue'
              ? 'Stay in the queue. The plan will wait for admission.'
              : 'Keep this tab active and your computer awake. Closing the panel cancels the run.'}
          </p>
        </section>
        <PlanSummary plan={plan} finish={finish} />
      </main>
      <footer>
        <button className="secondary" onClick={() => stop()}>
          <X /> Cancel scheduled run
        </button>
      </footer>
    </>
  )
}
