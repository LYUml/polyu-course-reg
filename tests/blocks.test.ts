// @vitest-environment jsdom
import { createElement, type ComponentProps } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { expect, it, onTestFinished, vi } from 'vitest'
import { PlanBlocks } from '../src/blocks'
import type { Subject } from '../src/plan'

const change: Subject = {
  id: 'change',
  code: 'COMP1234',
  from: { group: '221', components: ['TUT001'], approval: true },
  choices: [
    { group: '221', components: ['TUT002'] },
    { group: '221', components: ['TUT003'] },
  ],
  waitlist: false,
}
const add: Subject = {
  id: 'add',
  code: 'COMP2345',
  choices: [{ group: '221', components: ['LEC001'] }],
  waitlist: false,
}

function mount() {
  const host = document.createElement('div')
  const root = createRoot(host)
  onTestFinished(() => root.unmount())
  const subjects = [change, add]
  const verified = new Map<string, number>()
  const render = (overrides: Partial<ComponentProps<typeof PlanBlocks>> = {}) => {
    const props = {
      subjects,
      verified,
      live: true,
      can: true,
      open: vi.fn(),
      move: vi.fn(),
      start: vi.fn(),
      remove: vi.fn(),
      ...overrides,
    }
    flushSync(() => root.render(createElement(PlanBlocks, props)))
    return props
  }
  const click = (selector: string) =>
    flushSync(() => host.querySelector<HTMLButtonElement>(selector)!.click())
  return { host, render, click }
}

it('refreshes registration details when only the verified choice changes', () => {
  const { host, render } = mount()
  const status = () => host.querySelector('.blockManual')?.textContent
  render({ verified: new Map([[change.id, 1]]) })
  expect(status()).toBe('Registered in eStudent · Backup 1')
  render({ verified: new Map([[change.id, 0]]) })
  expect(status()).toBe('Registered in eStudent')
  render()
  expect(status()).toContain('Approval required')
  render({ subjects: [{ ...change, choices: [{ group: '222', components: ['TUT004'] }] }] })
  expect(host.textContent).toContain('TUT004')
  expect(host.textContent).not.toContain('TUT002')
})

it('uses current handlers for unchanged subjects and clears a cancelled removal', () => {
  const { host, render, click } = mount()
  render()
  const current = render()
  click('[title="Edit COMP1234"]')
  click('[aria-label="Move COMP2345 up"]')
  expect(current.open).toHaveBeenCalledExactlyOnceWith(change)
  expect(current.move).toHaveBeenCalledExactlyOnceWith(1, 0)
  const dismiss = '[aria-label="Remove COMP2345 from plan"]'
  click(dismiss)
  click('.blockConfirm button')
  expect(host.querySelector('.blockConfirm')).toBeNull()
  expect(current.remove).not.toHaveBeenCalled()
  click(dismiss)
  const updated = render()
  click('.blockConfirm .danger')
  expect(updated.remove).toHaveBeenCalledExactlyOnceWith(add)
})
