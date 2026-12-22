import { usePages, goToResult } from './all-pages'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, Search, Check, ChevronRight, X } from 'lucide-react'
import { lookup, type Session } from './bridge'
import type { Catalog, Classes, Offering } from './site'
import { canResume, matches, overlaps, validate, type Subject, type Plan } from './plan'
import { ClassTimes, IconBtn } from './ui'

type Props = {
  resume?: () => void
  session: Session
  plan: Plan
  initial: string
  onSave: (p: Plan) => Promise<void>
  onLock: (locked: boolean) => void
}
const tidy = (v: string) => v.normalize('NFKC').trim().toUpperCase()
const seats = (n: number | null) =>
  n === null ? 'Unknown' : n === 0 ? 'Full' : n === 1 ? '1 seat' : n + ' seats'
// Re-read only what the user has open. Discard replies from older renders.
// The only network-producing search is tied to the user's input below.
function usePage<T extends Classes | Catalog>(session: Session, op: 'classes' | 'catalog') {
  const [data, setData] = useState<T>()
  const [error, fail] = useState('')
  const { id, term, mode } = session
  const revision = useRef(0)
  const pause = useRef(false)
  useEffect(() => {
    let timer = 0
    async function read() {
      if (pause.current) return
      const stamp = ++revision.current
      try {
        const page = await lookup({ id, term, mode }, { op })
        if (stamp === revision.current) {
          setData((prev) => (JSON.stringify(prev) === JSON.stringify(page) ? prev : (page as T)))
          fail('')
        }
      } catch (e) {
        if (stamp === revision.current) {
          setData(undefined)
          fail((e as Error).message)
        }
      }
    }
    const changed = (m: { kind: string }, s: chrome.runtime.MessageSender) => {
      if (m.kind !== 'updated' || s.tab?.id !== id) return
      clearTimeout(timer)
      timer = window.setTimeout(read, 65)
    }
    chrome.runtime.onMessage.addListener(changed)
    void read()
    return () => {
      revision.current++
      clearTimeout(timer)
      chrome.runtime.onMessage.removeListener(changed)
    }
  }, [id, term, mode, op])
  return { data, error, setData, fail, revision, pause }
}
type ResultProps = {
  course: Offering
  saved: boolean
  view: (code: string, group: string, target?: number) => void
}

const SearchResult = memo(function SearchResult({ course, saved, view }: ResultProps) {
  const { code, title, groups, waitlist, page } = course
  return (
    <section className="result">
      <div className="row">
        <strong>{code}</strong>
        {saved && <small>In this plan</small>}
      </div>
      <div className="subjectName">{title}</div>
      <div className="groups">
        {groups.map((g) => (
          <button
            key={g.group}
            className="offering"
            disabled={g.full}
            aria-label={code + ' group ' + g.group}
            onClick={() => void view(code, g.group, page)}
          >
            <b>Group {g.group}</b>
            <span>{g.full ? (waitlist ? 'Full / waitlist' : 'Full') : seats(g.seats)}</span>
            {!g.full && <ChevronRight />}
          </button>
        ))}
      </div>
    </section>
  )
})

export function Finder({ session, initial, plan, onLock }: Props) {
  const { data: source, error, setData, fail, revision, pause } = usePage<Catalog>(session, 'catalog')
  const [raw, setRaw] = useState(initial)
  const [pending, setPending] = useState('')
  const [typing, setTyping] = useState(!!initial)
  const [collapsed, collapse] = useState(!!plan.subjects.length && !initial)
  const { data, progress, problem } = usePages(session, source, pause, onLock, revision, !collapsed)
  const input = useRef<HTMLInputElement>(null)
  const recent = useRef(0)
  const query = tidy(raw)
  const code = /^[A-Z0-9][A-Z0-9._/-]{1,31}$/.test(query)
  const savedCodes = useMemo(() => new Set(plan.subjects.map((s) => s.code.toUpperCase())), [plan.subjects])
  const items = useMemo(() => {
    const results = data?.subjects ?? []
    return query
      ? results.filter((s) => s.code.includes(query) || s.title.toUpperCase().includes(query))
      : results
  }, [data?.subjects, query])
  const local = items.length > 0
  // A page with no eligible rows can still have choices on other pages.
  const canExpand = collapsed && (local || !!data?.pagination)
  const broader = !!query && !!data?.query && data.query !== query && data.query.startsWith(query)
  const auto =
    typing &&
    session.mode === 'mock' &&
    !pending &&
    !progress &&
    (!local || broader) &&
    code &&
    query.length >= 3 &&
    query !== data?.query
  // Searching the current table must never schedule another request as a result
  // of an unrelated portal redraw. Only fresh user input enables auto search.
  useEffect(() => {
    if (local && !broader) setTyping(false)
  }, [local, broader, query])
  async function search() {
    if (!code || pending || progress) return
    const ticket = recent.current
    setTyping(false)
    collapse(false)
    setPending('search')
    pause.current = true
    revision.current++
    setData(undefined)
    fail('')
    onLock(true)
    try {
      const next = await lookup(session, { op: 'search', code: query })
      revision.current++
      setData(next)
      fail('')
      if (ticket === recent.current && !next.subjects.length && !next.pagination)
        fail(
          next.empty
            ? 'No results. Check the code or try another subject.'
            : 'No selectable groups on this page. Check the cart, waitlist and search results.',
        )
    } catch (e) {
      if (ticket === recent.current) fail((e as Error).message)
      setData(undefined)
    } finally {
      pause.current = false
      setPending('')
      onLock(false)
    }
  }
  useEffect(() => {
    if (!auto) return
    const timer = setTimeout(() => void search(), 650)
    return () => clearTimeout(timer)
  }, [auto, query, session.id, session.mode, session.term])
  const view = useCallback(
    async (code: string, group: string, target?: number) => {
      if (progress || pending) return
      pause.current = true
      const stamp = ++revision.current
      const active = () => stamp === revision.current
      setTyping(false)
      setPending('view')
      fail('')
      onLock(true)
      try {
        if (target && data) await goToResult(session, data.query, target, code, group, active)
        if (!active()) return
        await lookup(session, { op: 'view', code, group })
      } catch (e) {
        pause.current = false
        fail((e as Error).message)
        setPending('')
        onLock(false)
      }
    },
    [progress, pending, data, session, pause, revision, fail, onLock],
  )
  useEffect(() => {
    if (pending !== 'view') return
    const timer = setTimeout(() => {
      revision.current++
      setPending('')
      pause.current = false
      onLock(false)
      fail('Check the group and any message in eStudent.')
    }, 10000)
    return () => {
      clearTimeout(timer)
      onLock(false)
    }
  }, [pending, onLock])
  function change(value: string) {
    recent.current++
    setRaw(value.normalize('NFKC').toUpperCase())
    setTyping(true)
    collapse(false)
    fail('')
  }
  const visible = local && !pending && !collapsed && !progress
  return (
    <section className="quick">
      <form
        className="finder"
        onSubmit={(e) => {
          e.preventDefault()
          if (
            canExpand ||
            (local && (!code || query === data?.query || !items.some((s) => s.code.startsWith(query))))
          ) {
            collapse(false)
            setTyping(false)
          } else void search()
        }}
      >
        <label htmlFor="findCode">Find a subject</label>
        <div className="row">
          <div className="query">
            <input
              id="findCode"
              readOnly={pending === 'view'}
              ref={input}
              autoFocus={!!initial}
              autoComplete="off"
              aria-label="Find subject"
              placeholder={data?.subjects.length ? 'Code or title' : 'Subject code'}
              maxLength={32}
              value={raw}
              onChange={(e) => change(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && !progress && !pending) {
                  change('')
                  collapse(true)
                }
              }}
            />
            {!!raw && pending !== 'view' && (
              <IconBtn
                label="Clear search"
                onClick={() => {
                  change('')
                  input.current?.focus()
                }}
              >
                <X />
              </IconBtn>
            )}
          </div>
          <button
            type="submit"
            className="primary"
            disabled={!!pending || !!progress || (!code && !canExpand)}
          >
            <Search /> Search
          </button>
        </div>
        <div role="status">
          {progress ? (
            <p>{progress}</p>
          ) : pending ? (
            <p>{pending === 'view' ? 'Opening classes…' : 'Searching eStudent…'}</p>
          ) : error ? (
            <p className="fieldError">{error}</p>
          ) : visible ? (
            <div className="summaryBar">
              <p>
                {items.length} {items.length === 1 ? 'subject' : 'subjects'}{' '}
                {data?.pagination
                  ? 'across ' + data.pagination.last + ' pages'
                  : 'in eStudent · Select a group'}
              </p>
              <button type="button" className="link" onClick={() => collapse(true)}>
                Hide
              </button>
            </div>
          ) : canExpand ? (
            <button type="button" className="link" onClick={() => collapse(false)}>
              Show eStudent results
            </button>
          ) : auto ? (
            <p>Looking for {query}…</p>
          ) : data?.query && (!query || data.query === query) ? (
            <p>No matching groups. Check the results in eStudent.</p>
          ) : (
            <p>
              {session.mode === 'mock'
                ? 'Type a subject code to search Mock automatically.'
                : 'Enter a code and press Search to check eStudent.'}
            </p>
          )}
        </div>
      </form>
      {problem && (
        <p role="alert" className="fieldError">
          {problem}
        </p>
      )}
      {visible && (
        <div className="results">
          {items.map((course) => (
            <SearchResult
              key={course.code}
              course={course}
              saved={savedCodes.has(course.code)}
              view={view}
            />
          ))}
          <p className="disclaimer">eStudent checks eligibility during registration.</p>
        </div>
      )}
    </section>
  )
}
const typeOf = (v: string) => v.match(/^[A-Z]+/)?.[0] ?? ''
const names: Record<string, string> = {
  LEC: 'Lecture',
  LTL: 'Lecture / tutorial',
  WKS: 'Workshop',
  TUT: 'Tutorial',
  LAB: 'Lab',
  SEM: 'Seminar',
  PRA: 'Practical',
  STU: 'Studio',
}
const usable = (x: Classes['items'][number]) => !x.disabled && x.seats !== null && x.seats > 0
export function PickClasses(props: Props) {
  const { data, error } = usePage<Classes>(props.session, 'classes')
  if (!data)
    return (
      <section className="quick">
        <p role="status">{error || 'Reading classes from eStudent…'}</p>
      </section>
    )
  return <Choose key={JSON.stringify(data)} {...props} page={data} />
}
function Choose({ session, plan, onSave, page, resume }: Props & { page: Classes }) {
  const { code, group, items, full } = page
  const saved = plan.subjects.find((x) => x.code.toUpperCase() === code)
  const types = Array.from(new Set(items.map((x) => typeOf(x.code))))
  const options = (type: string) => items.filter((x) => typeOf(x.code) === type)
  const [picks, pick] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      types.map((type) => {
        const rows = options(type),
          checked = rows.filter((x) => x.checked)
        return [
          type,
          checked.length === 1 ? checked[0].code : rows.length === 1 && usable(rows[0]) ? rows[0].code : '',
        ]
      }),
    ),
  )
  const [busy, lock] = useState(false)
  const [error, fail] = useState('')
  const [done, finish] = useState(false)
  const checked = items.some((x) => x.checked)
  const chosen = items.filter((x) => picks[typeOf(x.code)] === x.code)
  const complete = !full && !types.includes('') && chosen.length === types.length && chosen.every(usable)
  const components = chosen.map((x) => x.code)
  const times = chosen.flatMap((x) => x.slots)
  const clash = times.some((s, i) => overlaps([s], times.slice(i + 1)))
  const position =
    saved?.choices.findIndex(
      (c) => c.group !== '*' && c.components.length > 0 && matches(c, group, components),
    ) ?? -1
  const missing = types.find((t) => !picks[t])
  const same = position !== -1
  const registered = page.registered
  const from = registered
    ? { group: registered.group, components: registered.components, approval: registered.approval }
    : undefined
  const unchanged = !!from && matches(from, group, components)
  const differentOrigin =
    !!saved &&
    (!!saved.from !== !!from ||
      (!!from && !!saved.from && !matches(saved.from, from.group, from.components)))
  const blocked = unchanged || differentOrigin || !complete || busy || clash || done
  useEffect(() => {
    if (!busy) return
    const timer = setTimeout(() => {
      lock(false)
      fail('Check the page and use Back in eStudent if needed.')
    }, 12000)
    return () => clearTimeout(timer)
  }, [busy])
  async function back() {
    lock(true)
    try {
      await lookup(session, { op: 'back', code, group })
    } catch (e) {
      fail((e as Error).message)
      lock(false)
    }
  }
  async function save() {
    if (blocked) return
    lock(true)
    try {
      const now = await lookup(session, { op: 'classes' })
      if (JSON.stringify(page) !== JSON.stringify(now))
        throw new Error('The classes changed. Review the current selection.')
      const choice = { group, components, ...(chosen.every((x) => x.slots.length) ? { slots: times } : {}) }
      const choices = saved?.choices.slice() ?? []
      if (same) choices[position] = choice
      else choices.push(choice)
      const subject: Subject = {
        id: saved?.id ?? crypto.randomUUID(),
        code,
        title: page.title || saved?.title || '',
        choices,
        waitlist: saved?.waitlist ?? false,
        ...(from ? { from } : {}),
      }
      const next = {
        ...plan,
        subjects: saved
          ? plan.subjects.map((s) => (s === saved ? subject : s))
          : [...plan.subjects, subject],
      }
      const err = validate(next)
      if (err.length) throw new Error(err[0])
      await onSave(next)
      finish(true)
      if (!checked) await back()
      else lock(false)
    } catch (e) {
      fail((e as Error).message)
      lock(false)
    }
  }
  return (
    <section className="quick classes">
      <div className="row">
        <h3>{code}</h3>
        <span>Group {group}</span>
      </div>
      <div className="subjectName">{page.title}</div>
      {from && (
        <div className="fromBox">
          <b>From · Group {from.group}</b>
          <p>{from.components.join(' · ')}</p>
          {from.approval && <p>Dropping requires approval.</p>}
          {resume &&
            !busy &&
            !done &&
            canResume(plan.subjects[0], page) &&
            chosen.every((x) => plan.subjects[0].choices[0].components.includes(x.code)) && (
              <>
                <p>Saved target · {plan.subjects[0].choices[0].components.join(' · ')}</p>
                <button className="primary" onClick={resume}>
                  Continue plan
                </button>
              </>
            )}
        </div>
      )}
      {done ? (
        <p role="status">
          <Check /> Saved to {plan.name}. Use Back in eStudent to return to search.
        </p>
      ) : (
        <>
          {types.map((t) => (
            <fieldset key={t}>
              <legend>{names[t] || t || 'Class'}</legend>
              {options(t).map((row) => (
                <label key={row.code} className={'classRow' + (!usable(row) || full ? ' unavailable' : '')}>
                  <input
                    type="radio"
                    name={t}
                    value={row.code}
                    aria-label={row.code}
                    checked={picks[t] === row.code}
                    disabled={!usable(row) || full || busy}
                    onChange={() => pick({ ...picks, [t]: row.code })}
                  />
                  <span>
                    <b>{row.code}</b>
                    <ClassTimes slots={row.slots} />
                    {!row.slots.length && <small>Check times in eStudent</small>}
                  </span>
                  <small>{row.disabled ? 'Unavailable' : seats(row.seats)}</small>
                </label>
              ))}
            </fieldset>
          ))}
          <p role="status">
            {differentOrigin
              ? 'Current registration differs from the saved step. Review that step first.'
              : unchanged
                ? 'That is your current class. Choose a different session.'
                : full
                  ? 'This group is full. Check waitlisting in eStudent.'
                  : clash
                    ? 'These classes overlap. Choose another time.'
                    : missing
                      ? 'Choose one ' + (names[missing]?.toLowerCase() || missing) + ' to continue.'
                      : !complete
                        ? 'Check availability in eStudent.'
                        : from
                          ? 'Run prepares this change in your cart.'
                          : 'Saves to this plan only. Your cart stays unchanged.'}
          </p>
          <button className="primary" onClick={() => void save()} disabled={blocked}>
            <Check />
            {same ? 'Update class times' : saved ? 'Add as backup' : from ? 'Save change' : 'Save to plan'}
          </button>
          {checked ? (
            <p>Use Back in eStudent to leave this page with checked classes.</p>
          ) : (
            <button className="link" disabled={busy} onClick={() => void back()}>
              <ArrowLeft />
              Back to search
            </button>
          )}
        </>
      )}
      {error && (
        <p className="fieldError" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
