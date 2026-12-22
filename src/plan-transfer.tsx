import { useEffect, useRef, useState } from 'react'
import { Download, FileUp, Upload } from 'lucide-react'
import { confirmsOnRun, validate, type Choice, type Plan } from './plan'
import './transfer.css'

const limit = 500_000
const sizeError = 'Choose a plan of 500 KB or less.'

export function parsePlanText(text: string, fallbackTerm = ''): Plan {
  if (text.length > limit || new TextEncoder().encode(text).length > limit) throw new Error(sizeError)
  let plan: Plan
  try {
    plan = JSON.parse(text.trim())
  } catch {
    throw new Error('Invalid JSON. Paste the complete plan or choose the exported file.')
  }
  const [problem] = validate(plan)
  if (problem) throw new Error(problem)
  if (!plan.term && !fallbackTerm) throw new Error('Include an academic term in the plan.')
  return plan.term ? plan : { ...plan, term: fallbackTerm }
}

export function downloadPlan(plan: Plan) {
  const blob = new Blob([JSON.stringify(plan)], { type: 'application/json' })
  if (blob.size > limit) throw new Error('Split this plan into smaller plans before exporting.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'course-reg.private.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}

function describe(c: Choice) {
  const group = c.group === '*' ? 'Any group' : 'Group ' + c.group
  return group + ' · ' + (c.components.join(' · ') || 'Auto if unambiguous')
}

export function PlanSummary({ plan, finish }: { plan: Plan; finish?: string }) {
  const count = plan.subjects.length
  return (
    <div className="transferPreview">
      <h3>{plan.name}</h3>
      <p>
        {plan.term} · {count} {count === 1 ? 'step' : 'steps'}
      </p>
      <p>
        {finish ??
          (plan.finish === 'cart'
            ? 'Stop at the cart'
            : confirmsOnRun(plan)
              ? 'Run confirms the plan if every step matches.'
              : 'Open Preview for review')}
      </p>
      <ol aria-label={finish ? 'Scheduled steps' : 'Imported steps'}>
        {plan.subjects.map((s) => (
          <li key={s.id}>
            <strong>
              {s.from ? 'Change' : 'Add'} {s.code}
            </strong>
            {s.from && <p>From · {describe(s.from)}</p>}
            {s.choices.map((c, i) => (
              <p key={i}>
                {i ? 'Backup ' + i + ' · ' : s.from ? 'To · ' : ''}
                {describe(c)}
              </p>
            ))}
            {s.from?.approval && <p className="fieldError">Approval required to drop</p>}
            {!s.from && s.waitlist && <p className="fieldError">Waitlist allowed</p>}
          </li>
        ))}
      </ol>
      {plan.subjects.some((s) => !s.from) && (
        <p>
          If an addition is unavailable,{' '}
          {plan.onUnavailable === 'pause' ? 'pause the plan.' : 'skip it and continue.'}
        </p>
      )}
    </div>
  )
}

type Props = {
  add: (plan: Plan) => void
  fail: (message: string) => void
  plan?: Plan
}

function ImportDialog({ term, cancel, add }: { term?: string; cancel: () => void; add: Props['add'] }) {
  const modal = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Plan>()
  const [error, setError] = useState('')
  useEffect(() => {
    modal.current?.showModal()
  }, [])
  async function read(source: File | string) {
    setError('')
    if (!source) return
    try {
      let text: string
      if (typeof source === 'string') text = source
      else {
        if (source.size > limit) throw new Error(sizeError)
        setBusy(true)
        text = await source.text()
      }
      setPreview(parsePlanText(text, term))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the selected file.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <dialog ref={modal} className="transferDialog" aria-label="Import plan" onClose={cancel}>
      <h2>{preview ? 'Review plan' : 'Import plan'}</h2>
      {preview ? (
        <>
          <PlanSummary plan={preview} />
          <p>Import saves a new plan on this device. It won’t run until you start it.</p>
        </>
      ) : (
        <>
          <button
            type="button"
            className="secondary"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            <FileUp aria-hidden /> {busy ? 'Reading file…' : 'Choose JSON file'}
          </button>
          <input
            hidden
            type="file"
            accept=".json,application/json"
            ref={input}
            onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              if (file) void read(file)
              e.currentTarget.value = ''
            }}
          />
          <label>
            Paste plan JSON
            <textarea
              rows={4}
              disabled={busy}
              spellCheck={false}
              placeholder="Paste the contents of an exported plan"
              onChange={(e) => void read(e.currentTarget.value)}
            />
          </label>
          {error ? (
            <p role="alert" className="fieldError">
              {error}
            </p>
          ) : (
            <p>Up to 500 KB. You can review all steps before importing.</p>
          )}
        </>
      )}
      <div className="transferActions">
        <button type="button" onClick={() => modal.current?.close()}>
          Cancel
        </button>
        {preview && (
          <button
            type="button"
            className="primary"
            onClick={() => {
              modal.current?.close()
              add(preview)
            }}
          >
            Import plan
          </button>
        )}
      </div>
    </dialog>
  )
}

export function PlanTransfer({ plan, add, fail }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <div className="planTransfer">
      <button type="button" className="link" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Upload aria-hidden /> Import plan
      </button>
      {!!plan?.subjects.length && (
        <button
          type="button"
          onClick={() => {
            try {
              downloadPlan(plan)
            } catch (e) {
              fail((e as Error).message)
            }
          }}
        >
          <Download aria-hidden /> Export plan
        </button>
      )}
      {open && <ImportDialog term={plan?.term} add={add} cancel={() => setOpen(false)} />}
    </div>
  )
}
