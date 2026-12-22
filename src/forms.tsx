import { useState } from 'react'
import { ChevronDown, ChevronUp, Info, Search, X } from 'lucide-react'
import { validate, type Plan, type Subject } from './plan'
import { ClassTimes, IconBtn } from './ui'

const dateValue = (t: number) => (t ? new Date(t + 8 * 3600000).toISOString().slice(0, 16) : '')
const readable = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Hong_Kong',
  weekday: 'short',
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

export function Reminder({
  start,
  save,
  imported,
  readTime,
}: {
  start: number
  save: (t: number) => void
  imported?: number
  readTime?: () => void
}) {
  const [value, setValue] = useState(dateValue(start))
  const time = Date.parse(value + ':00+08:00')
  const valid = Number.isFinite(time) && time > Date.now()
  return (
    <section className="form">
      {readTime && !imported && (
        <button className="secondary" onClick={readTime}>
          Use Checklist time
        </button>
      )}
      {!!imported && <div className="guide">From Personal Checklist · {readable.format(imported)} HKT</div>}
      <label>
        Assigned start · Hong Kong time
        <input
          type="datetime-local"
          value={value}
          aria-describedby="start-preview"
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      <div className="timePreview" id="start-preview" aria-live="polite">
        {Number.isFinite(time)
          ? readable.format(time) + ' HKT'
          : 'Open Personal Checklist and choose Use Checklist time in the panel, or enter the time above.'}
        {value && !valid && <p className="warn">Choose a future date and time.</p>}
      </div>
      <p>Chrome will remind you five minutes before registration and at your start time.</p>
      <button
        className="primary"
        disabled={!valid}
        onClick={() => {
          if (time > Date.now()) save(time)
        }}
      >
        Set reminder
      </button>
      {!!start && <button onClick={() => save(0)}>Clear reminder</button>}
      <details className="guide help">
        <summary>
          <Info /> On registration day
        </summary>
        <ol>
          <li>Keep Chrome running with notifications on. Sign in on one eStudent tab.</li>
          <li>If queued, stay in that tab. Avoid refreshing or going back.</li>
          <li>Follow eStudent’s instructions if the times differ.</li>
        </ol>
        <p>
          Queue alerts work on recognized eStudent pages only. External queues and sign-in screens are
          outside the extension’s reach.
        </p>
      </details>
    </section>
  )
}

export function Editor({
  plan,
  initial,
  save,
  remove,
  find,
}: {
  plan: Plan
  initial: Subject
  save: (s: Subject) => void
  remove?: () => void
  find?: () => void
}) {
  const [choices, setChoices] = useState(initial.choices)
  const [waitlist, setWait] = useState(initial.waitlist)
  const [confirm, ask] = useState(false)
  const subject = { ...initial, choices, waitlist }
  const dirty =
    waitlist !== initial.waitlist ||
    choices.length !== initial.choices.length ||
    choices.some((choice, i) => choice !== initial.choices[i])
  const errors = validate({
    ...plan,
    subjects: [...plan.subjects.filter((s) => s.id !== initial.id), subject],
  })
  function updateChoices(next: Subject['choices']) {
    ask(false)
    setChoices(next)
  }
  function move(i: number, j: number) {
    const next = choices.slice()
    ;[next[i], next[j]] = [next[j], next[i]]
    updateChoices(next)
  }
  return (
    <form
      className="form editor"
      onSubmit={(e) => {
        e.preventDefault()
        if (!errors.length) save(subject)
      }}
    >
      <div>
        <h3>{initial.code}</h3>
        {initial.title && <p>{initial.title}</p>}
        {initial.from && (
          <div className="fromBox">
            <b>From · Group {initial.from.group}</b>
            <p>{initial.from.components.join(' · ')}</p>
            <p>
              {initial.from.approval ? 'Dropping requires approval. ' : ''}Switch only if seats are
              available. Never drop the original class.
            </p>
          </div>
        )}
      </div>
      {choices.map((choice, i) => {
        const rank = i ? 'Fallback ' + i : initial.from ? 'To' : 'First choice'
        return (
          <div key={initial.choices.indexOf(choice)} className="choice" role="group" aria-label={rank}>
            <div className="row">
              <b>{rank}</b>
              <div className="spacer" />
              {i > 0 && (
                <IconBtn label={'Move ' + rank + ' up'} onClick={() => move(i, i - 1)}>
                  <ChevronUp />
                </IconBtn>
              )}
              {i < choices.length - 1 && (
                <IconBtn label={'Move ' + rank + ' down'} onClick={() => move(i, i + 1)}>
                  <ChevronDown />
                </IconBtn>
              )}
              {choices.length > 1 && (
                <IconBtn
                  label={'Remove ' + rank}
                  onClick={() => updateChoices(choices.filter((_, j) => i !== j))}
                >
                  <X />
                </IconBtn>
              )}
            </div>
            <div className="selection">
              <span className="gid">Group {choice.group}</span>
              <span>{choice.components.join(' · ')}</span>
            </div>
            <ClassTimes slots={choice.slots} />
          </div>
        )
      })}
      {find && (
        <>
          <button
            className="link addChoice"
            type="button"
            disabled={dirty || choices.length >= 32}
            onClick={find}
          >
            <Search /> Find another class
          </button>
          {dirty && (
            <p className="timeHint" role="status">
              Save changes before finding another class.
            </p>
          )}
          {!dirty && choices.length >= 32 && (
            <p className="timeHint">Remove a choice to add another class.</p>
          )}
        </>
      )}
      {!initial.from && (
        <>
          <label className="toggle">
            <input
              type="checkbox"
              checked={waitlist}
              onChange={(e) => {
                ask(false)
                setWait(e.target.checked)
              }}
            />
            Accept waitlist if offered
          </label>
          <p>
            {waitlist
              ? 'A full group can be selected before an open backup.'
              : 'Both modes check seats before adding. If the last seat goes before Confirm, eStudent may waitlist you.'}
          </p>
        </>
      )}
      {errors.length > 0 && (
        <p className="warn" role="alert">
          {errors[0]}
        </p>
      )}
      <button className="primary" disabled={!!errors.length}>
        Save subject
      </button>
      {remove &&
        (confirm ? (
          <div className="group">
            <button className="danger" type="button" onClick={remove}>
              Confirm removal from plan
            </button>
            <button type="button" onClick={() => ask(false)}>
              Cancel
            </button>
          </div>
        ) : (
          <button className="danger" type="button" onClick={() => ask(true)}>
            Remove from plan
          </button>
        ))}
    </form>
  )
}
