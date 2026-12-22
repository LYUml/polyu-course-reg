import type { ReactNode } from 'react'
import type { Slot } from './plan'
import type { Mode } from './site'

// Keep the eStudent mode keys stable across saved plans and extension messages.
export const modeName = { mock: 'Mock', live: 'Official', none: 'eStudent' } as const

export function ModeBadge({ mode }: { mode: Mode }) {
  return <b className={'mode ' + mode}>{mode === 'none' ? modeName.none : modeName[mode].toUpperCase()}</b>
}

const minutes = (t: number) =>
  String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0')
export function ClassTimes({ slots }: { slots?: Slot[] }) {
  if (!slots?.length) return null
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const entries = [...slots].sort((a, b) => a.day - b.day || a.start - b.start)
  return (
    <span className="times">
      {entries.map((s, i) => (
        <span key={i} title={s.weeks?.length ? 'Weeks ' + s.weeks.join(', ') : 'Weeks not specified'}>
          {days[s.day - 1]} {minutes(s.start)}–{minutes(s.end)}
        </span>
      ))}
    </span>
  )
}
export function IconBtn({
  label,
  children,
  onClick,
  disabled = false,
}: {
  label: string
  children: ReactNode
  onClick: () => void
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="icon"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
