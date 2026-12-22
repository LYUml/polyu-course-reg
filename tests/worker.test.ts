import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

function event<T extends unknown[] = []>() {
  let listener: (...args: T) => void
  return {
    addListener(fn: typeof listener) {
      listener = fn
    },
    emit(...args: T) {
      listener(...args)
    },
  }
}

const epoch = Date.UTC(2026, 11, 21)
const minute = 60_000
const url = 'https://www38.polyu.edu.hk/eStudent/secure/home.jsf'
// Flush the worker's promise chain, including tasks appended by rapid page changes.
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function makeBrowser() {
  const session = new Map<string, unknown>()
  const alarms = new Map<string, number>()
  const badges = new Map<number, string>()
  const prefs = { startAt: 0 }
  const sender = { id: 'self', tab: { id: 17 }, frameId: 0, url }
  const api = {
    sidePanel: { setPanelBehavior: vi.fn() },
    runtime: {
      id: sender.id,
      onInstalled: event(),
      onStartup: event(),
      onMessage: event<[unknown, Partial<typeof sender>]>(),
    },
    tabs: { onRemoved: event<[number]>() },
    notifications: { create: vi.fn() },
    storage: {
      local: { get: async () => ({ ...prefs }) },
      session: {
        get: async (key: string) => ({ [key]: session.get(key) }),
        set: async (values: Record<string, unknown>) => {
          for (const [key, value] of Object.entries(values)) session.set(key, value)
        },
        remove: async (key: string) => session.delete(key),
      },
      onChanged: event<[object, string]>(),
    },
    action: {
      setBadgeBackgroundColor: vi.fn(),
      setBadgeText: async ({ tabId, text }: { tabId: number; text: string }) => badges.set(tabId, text),
    },
    alarms: {
      onAlarm: event<[{ name: string; scheduledTime: number }]>(),
      create: async (name: string, { when }: { when: number }) => alarms.set(name, when),
      clear: async (name: string) => alarms.delete(name),
    },
  }
  function send(entry: string, overrides: Partial<typeof sender> = {}) {
    api.runtime.onMessage.emit({ kind: 'entry', entry }, { ...sender, ...overrides })
  }
  function change(startAt: number) {
    prefs.startAt = startAt
    api.storage.onChanged.emit({ startAt: { newValue: startAt } }, 'local')
  }
  return { api, session, alarms, badges, prefs, send, change, notify: api.notifications.create }
}

let browser: ReturnType<typeof makeBrowser>
let now: number
beforeEach(async () => {
  vi.resetModules()
  browser = makeBrowser()
  now = epoch
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  vi.stubGlobal('chrome', browser.api)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')))
  await import('../src/worker')
})
afterEach(async () => {
  await flush()
  const network = fetch
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  expect(network).not.toHaveBeenCalled()
})

describe('local start reminders', () => {
  const start = epoch + 10 * minute
  const early = { name: 'registration:prepare', scheduledTime: start - 5 * minute }
  const due = { name: 'registration:start', scheduledTime: start }

  it('restores future alarms and replaces or cancels them when the time changes', async () => {
    const { api, alarms, prefs, change } = browser
    expect(api.sidePanel.setPanelBehavior).toHaveBeenCalledWith({ openPanelOnActionClick: true })
    prefs.startAt = start
    api.runtime.onStartup.emit()
    await flush()
    expect(alarms).toEqual(
      new Map([
        [early.name, early.scheduledTime],
        [due.name, start],
      ]),
    )
    change(epoch + minute)
    await flush()
    expect(alarms).toEqual(new Map([[due.name, epoch + minute]]))
    change(0)
    await flush()
    expect(alarms.size).toBe(0)
  })

  it('notifies at both times, ignoring a delayed early warning at start', async () => {
    const { api, change, notify } = browser
    change(start)
    await flush()
    now = early.scheduledTime
    api.alarms.onAlarm.emit(early)
    await flush()
    expect(notify).toHaveBeenCalledOnce()
    now = start
    api.alarms.onAlarm.emit(early)
    api.alarms.onAlarm.emit(due)
    await flush()
    expect(notify).toHaveBeenCalledTimes(2)
  })

  it('discards cancelled, replaced and stale alarms after sleep', async () => {
    const { api, prefs, notify } = browser
    now = start
    api.alarms.onAlarm.emit(due)
    await flush()
    prefs.startAt = start + minute
    api.alarms.onAlarm.emit(due)
    await flush()
    prefs.startAt = start
    now += 6 * minute
    api.alarms.onAlarm.emit(due)
    await flush()
    expect(notify).not.toHaveBeenCalled()
  })
})

describe('per-tab queue and sign-in alerts', () => {
  it('preserves queue through blank and unexpected pages and ignores other tabs and frames', async () => {
    const { api, send, notify, badges, session } = browser
    send('queue')
    send('other')
    send('unknown')
    send('home', { frameId: 1 })
    send('login', { id: 'foreign' })
    send('search', { tab: { id: 18 } })
    send('home', { url: 'https://www38.polyu.edu.hk.example.com/eStudent/' })
    await flush()
    expect(notify).not.toHaveBeenCalled()
    expect(badges.get(17)).toBe('Q')
    send('semester')
    send('semester')
    await flush()
    expect(notify).toHaveBeenCalledOnce()
    expect(badges.get(17)).toBe('IN')
    api.tabs.onRemoved.emit(17)
    await flush()
    expect(session.has('entry:17')).toBe(false)
    expect(session.has('entry:18')).toBe(true)
  })

  it('deduplicates rapid queue changes but alerts on a later queue and a login interruption', async () => {
    const { send, notify, badges } = browser
    send('queue')
    send('search')
    send('queue')
    send('components')
    await flush()
    expect(notify).toHaveBeenCalledOnce()
    now += minute
    send('queue')
    send('closed')
    await flush()
    expect(notify).toHaveBeenCalledTimes(2)
    expect(badges.get(17)).toBe('WAIT')
    send('expired')
    send('login')
    await flush()
    expect(notify).toHaveBeenCalledTimes(3)
    expect(badges.get(17)).toBe('!')
  })

  it('distinguishes first login from sign-in required after queue or authenticated access', async () => {
    const { send, notify } = browser
    send('login')
    await flush()
    expect(notify).not.toHaveBeenCalled()
    send('queue')
    send('login')
    await flush()
    expect(notify).toHaveBeenCalledWith('entry:17', expect.objectContaining({ title: 'Sign-in needed' }))
    now += minute
    send('preview')
    send('login')
    await flush()
    expect(notify).toHaveBeenCalledTimes(2)
  })
})
