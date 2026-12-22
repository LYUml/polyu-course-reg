import { memo, useCallback, useState } from 'react'
import { ArrowLeftRight, ArrowRight, ChevronDown, ChevronUp, GripVertical, Plus, X } from 'lucide-react'
import type { Choice, Subject } from './plan'
import { ClassTimes, IconBtn } from './ui'
import './blocks.css'

type Props = {
  subjects: Subject[]
  verified: Map<string, number>
  open: (s: Subject) => void
  move: (from: number, to: number) => void
  live: boolean
  can: boolean
  start: (s: Subject) => void
  remove: (s: Subject) => void
}

function Session({ label, choice }: { label: string; choice: Choice }) {
  return (
    <span className="blockSession">
      <span className="blockLine">
        <span>{label}</span>
        <b>{choice.group === '*' ? 'Any' : choice.group}</b>
        <span>{choice.components.join(' · ') || 'Auto if only one option'}</span>
      </span>
      <ClassTimes slots={choice.slots} />
    </span>
  )
}

// Reordering and confirmation controls change independently of course details.
const SubjectDetails = memo(function SubjectDetails({
  subject: s,
  registered,
}: {
  subject: Subject
  registered?: number
}) {
  const change = !!s.from
  const Action = change ? ArrowLeftRight : Plus
  return (
    <>
      <span className="courseTitle">
        <span className={'blockAction' + (change ? ' change' : '')}>
          <Action aria-hidden />
        </span>
        {change ? 'Change' : 'Add'}
        <strong>{s.code}</strong>
        {!change && (
          <span className={'policy' + (s.waitlist ? ' optIn' : '')}>
            {s.waitlist ? 'Waitlist allowed' : 'Seats only'}
          </span>
        )}
      </span>
      {s.title && (
        <span className="subjectName" title={s.title}>
          {s.title}
        </span>
      )}
      {s.from && <Session label="From" choice={s.from} />}
      {s.choices.map((choice, j) => (
        <Session key={j} label={j ? 'Backup ' + j : change ? 'To' : 'Group'} choice={choice} />
      ))}
      {registered !== undefined ? (
        <span className="blockManual">
          Registered in eStudent{registered ? ' · Backup ' + registered : ''}
        </span>
      ) : (
        s.from?.approval && <span className="blockManual">Approval required to drop · Switch only</span>
      )}
    </>
  )
})

// Static icons can be reused even when the order or action handlers change.
const upIcon = <ChevronUp />
const downIcon = <ChevronDown />
const gripIcon = <GripVertical aria-hidden />
const removeIcon = <X />

type BlockProps = Omit<Props, 'subjects' | 'verified'> & {
  subject: Subject
  index: number
  count: number
  registered?: number
  removing: boolean
  setRemoving: (subject?: Subject) => void
  setDrag: (subject?: Subject) => void
}

const Block = memo(function Block({
  subject: s,
  index: i,
  count,
  registered,
  open,
  move: reorder,
  live,
  can,
  start,
  remove,
  removing,
  setRemoving,
  setDrag,
}: BlockProps) {
  return (
    <>
      <div className="blockOrder">
        <IconBtn label={'Move ' + s.code + ' up'} disabled={i === 0} onClick={() => reorder(i, i - 1)}>
          {upIcon}
        </IconBtn>
        <span
          className="blockHandle"
          draggable={count > 1}
          title="Drag to reorder"
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = 'move'
            event.dataTransfer.setData('application/x-plan-step', String(i))
            const block = event.currentTarget.closest('li')
            if (block) event.dataTransfer.setDragImage(block, 15, 42)
            setDrag(s)
            setRemoving(undefined)
          }}
          onDragEnd={() => setDrag(undefined)}
        >
          {i + 1}
          {count > 1 && gripIcon}
        </span>
        <IconBtn
          label={'Move ' + s.code + ' down'}
          disabled={i === count - 1}
          onClick={() => reorder(i, i + 1)}
        >
          {downIcon}
        </IconBtn>
      </div>
      <div className="blockBody">
        <button className="details" onClick={() => open(s)} title={'Edit ' + s.code}>
          <SubjectDetails subject={s} registered={registered} />
        </button>
        <div className="blockDismiss">
          <IconBtn
            label={'Remove ' + s.code + ' from plan'}
            onClick={() => setRemoving(removing ? undefined : s)}
          >
            {removeIcon}
          </IconBtn>
        </div>
        {removing ? (
          <div
            className="blockConfirm"
            onKeyDown={(e) => {
              if (e.key === 'Escape') setRemoving(undefined)
            }}
          >
            <span>Remove from plan?</span>
            <button onClick={() => setRemoving(undefined)}>Cancel</button>
            <button
              className="danger"
              onClick={() => {
                setRemoving(undefined)
                remove(s)
              }}
            >
              Remove
            </button>
          </div>
        ) : (
          live &&
          !s.from && (
            <button className="prepare" disabled={!can} onClick={() => start(s)}>
              Prepare {s.code} <ArrowRight />
            </button>
          )
        )}
      </div>
    </>
  )
})

export function PlanBlocks({ subjects, verified, move, ...actions }: Props) {
  const [drag, setDrag] = useState<Subject>()
  const [over, setOver] = useState<number>()
  const [removing, setRemoving] = useState<Subject>()
  const [announcement, announce] = useState('')
  const source = drag ? subjects.indexOf(drag) : -1
  const dragStep = useCallback((subject?: Subject) => {
    setDrag(subject)
    setOver(undefined)
  }, [])
  const reorder = useCallback(
    (from: number, to: number) => {
      dragStep()
      setRemoving(undefined)
      if (from === to || !subjects[from] || !subjects[to]) return
      announce(`${subjects[from].code} moved to step ${to + 1} of ${subjects.length}.`)
      move(from, to)
    },
    [subjects, move, dragStep],
  )
  return (
    <ol className="planBlocks" aria-label="Plan steps">
      {subjects.map((s, i) => {
        const position =
          source >= 0 && over === i && source !== i ? (source < i ? 'after' : 'before') : undefined
        return (
          <li
            className="course"
            key={s.id}
            data-dragging={s === drag || undefined}
            data-insert={position}
            onDragOver={(event) => {
              if (source < 0) return
              event.preventDefault()
              event.dataTransfer.dropEffect = 'move'
              setOver(i)
            }}
            onDrop={(event) => {
              if (source < 0) return
              event.preventDefault()
              reorder(source, i)
            }}
          >
            <Block
              {...actions}
              subject={s}
              index={i}
              count={subjects.length}
              registered={verified.get(s.id)}
              move={reorder}
              removing={removing === s}
              setRemoving={setRemoving}
              setDrag={dragStep}
            />
          </li>
        )
      })}
      <li role="status" className="blockAnnouncement">
        {announcement}
      </li>
    </ol>
  )
}
