import { useEffect, useState, type ComponentProps } from 'react'
import { ArrowLeftRight, ChevronRight, Plus, ArrowLeft } from 'lucide-react'
import { lookup } from './bridge'
import type { Enrolled, Offering } from './site'
import { Finder } from './finder'

type Props = ComponentProps<typeof Finder>
export function PlanActions(props: Props) {
  const [change, show] = useState(
    () => !!props.initial && !!props.plan.subjects.find((s) => s.from && s.code === props.initial),
  )
  const [locked, lock] = useState(false)
  return (
    <>
      <div className="actionTabs" role="group" aria-label="Plan action">
        <button disabled={locked} aria-pressed={!change} onClick={() => show(false)}>
          <Plus />
          Add subject
        </button>
        <button disabled={locked} aria-pressed={change} onClick={() => show(true)}>
          <ArrowLeftRight />
          Change class
        </button>
      </div>
      {change ? (
        <ChangePicker
          {...props}
          onLock={(v) => {
            lock(v)
            props.onLock(v)
          }}
        />
      ) : (
        <Finder {...props} />
      )}
    </>
  )
}

function ChangePicker({ session, plan, onLock }: Props) {
  const [rows, list] = useState<Enrolled[]>()
  const [source, select] = useState<Enrolled>()
  const [offering, options] = useState<Offering>()
  const [message, say] = useState('')
  const [busy, setBusy] = useState(false)
  const { id, mode, term } = session
  useEffect(() => {
    let active = true
    lookup({ id, mode, term }, { op: 'enrolled' }).then(
      (values) => {
        if (active) list(values)
      },
      (e) => {
        if (active) say(e.message)
      },
    )
    return () => {
      active = false
    }
  }, [id, mode, term])
  function reset() {
    select(undefined)
    options(undefined)
    say('')
  }
  function lock(value: boolean) {
    setBusy(value)
    onLock(value)
  }
  async function choose(s: Enrolled) {
    if (busy) return
    select(s)
    say('')
    lock(true)
    try {
      const data = await lookup(session, { op: 'search', change: true, code: s.code })
      const course = data.subjects.find((o) => o.code === s.code)
      if (!course) say('No selectable group for this subject. Your current class is unchanged.')
      options(course)
    } catch (e) {
      say((e as Error).message)
    } finally {
      lock(false)
    }
  }
  async function open(group: string) {
    if (!source || busy) return
    say('')
    lock(true)
    try {
      await lookup(session, { op: 'inspect', code: source.code, group })
    } catch (e) {
      say((e as Error).message)
      lock(false)
    }
  }
  useEffect(() => {
    if (!busy || !offering) return
    const timer = setTimeout(() => {
      lock(false)
      say('Check the message in eStudent. No class was dropped.')
    }, 10000)
    return () => clearTimeout(timer)
  }, [busy, offering])
  useEffect(() => () => onLock(false), [])
  return (
    <section className="quick currentClasses">
      {!source ? (
        <>
          <h3>Which class do you want to change?</h3>
          {rows?.map((s) => (
            <button
              className="registered"
              key={s.code}
              aria-label={'Change ' + s.code}
              onClick={() => void choose(s)}
            >
              <span>
                <b>{s.code}</b>
                <small>
                  Group {s.group} · {s.components.join(' · ')}
                </small>
              </span>
              <ChevronRight />
            </button>
          ))}
          {!message && !rows && <p>Reading registered classes…</p>}
          {rows?.length === 0 && <p>No registered classes detected in this semester.</p>}
        </>
      ) : (
        <>
          <button className="link" onClick={reset} disabled={busy}>
            <ArrowLeft />
            Registered classes
          </button>
          <h3>{source.code}</h3>
          <p>
            Current · Group {source.group} · {source.components.join(' · ')}
          </p>
          {source.approval && <p className="fieldError">Dropping this class requires approval.</p>}
          {busy ? (
            <p role="status">{offering ? 'Opening classes…' : 'Checking groups…'}</p>
          ) : (
            offering && (
              <>
                <div className="subjectName">{offering.title}</div>
                <b>Choose a group to see classes</b>
                <div className="groups">
                  {offering.groups.map((g) => (
                    <button
                      key={g.group}
                      disabled={g.full}
                      className="offering"
                      aria-label={source.code + ' group ' + g.group}
                      onClick={() => void open(g.group)}
                    >
                      <b>Group {g.group}</b>
                      <span>{g.full ? 'Full' : g.seats + ' seats'}</span>
                      {!g.full && <ChevronRight />}
                    </button>
                  ))}
                </div>
              </>
            )
          )}
        </>
      )}
      {message && (
        <p className="fieldError" role="alert">
          {message}
        </p>
      )}
      <p className="disclaimer">Plan a new session here. Your current registration stays in place.</p>
    </section>
  )
}
