import type { Entry } from './entry'

type Page = Entry | 'components'
type Last = { page: Page; alert?: 'entry' | 'login'; at?: number }
const normal = new Set<Page>(['home', 'semester', 'search', 'components', 'preview', 'closed'])
const reminders = new Map([
  ['registration:prepare', 300_000],
  ['registration:start', 0],
])
const key = (tabId: number) => 'entry:' + tabId

// Keep rapid AJAX transitions and changes to the reminder in event order.
let pending = Promise.resolve()
function run(job: () => Promise<void>) {
  pending = pending.then(job).catch(() => console.warn('Course Reg could not update an alert.'))
}

function notify(id: string, title: string, message: string) {
  return chrome.notifications.create(id, { type: 'basic', iconUrl: 'icon128.png', title, message })
}

async function getStart(): Promise<number> {
  const { startAt } = await chrome.storage.local.get('startAt')
  return typeof startAt === 'number' && Number.isSafeInteger(startAt) ? startAt : 0
}

async function schedule() {
  const start = await getStart()
  await Promise.all(
    Array.from(reminders, async ([name, offset]) => {
      const when = start - offset
      if (when > Date.now()) await chrome.alarms.create(name, { when })
      else await chrome.alarms.clear(name)
    }),
  )
}

void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
chrome.runtime.onInstalled.addListener(() => run(schedule))
chrome.runtime.onStartup.addListener(() => run(schedule))
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.startAt) run(schedule)
})
chrome.alarms.onAlarm.addListener(({ name, scheduledTime }) => {
  const offset = reminders.get(name)
  if (offset === undefined) return
  run(async () => {
    const start = await getStart()
    const now = Date.now()
    // Discard cancelled alarms and stale wake-ups after sleep.
    if (!start || scheduledTime !== start - offset || now > start + 300_000) return
    if (offset && now >= start) return
    if (offset)
      await notify(
        'registration',
        'Registration starts soon',
        'Check your eStudent tab. Stay in the same tab if you are in a queue.',
      )
    else
      await notify(
        'registration',
        'Your planned start time has arrived',
        'Check your place in eStudent and follow the instructions on screen.',
      )
  })
})

async function observe(tabId: number, page: Page) {
  const storageKey = key(tabId)
  const prev = (await chrome.storage.session.get(storageKey))[storageKey] as Last | undefined
  if (prev?.page === page) return
  const leftQueue = prev?.page === 'queue'
  const needLogin = page === 'login' || page === 'expired'
  const promptLogin =
    needLogin && (leftQueue || (prev && normal.has(prev.page)) || (!prev && page === 'expired'))
  const alert = promptLogin ? 'login' : leftQueue && normal.has(page) ? 'entry' : undefined
  const now = Date.now()
  const repeat = prev?.alert === alert && now - (prev?.at ?? 0) < 30_000
  const next: Last = { ...prev, page }
  if (alert && !repeat) Object.assign(next, { alert, at: now })
  await chrome.storage.session.set({ [storageKey]: next })

  const text = page === 'queue' ? 'Q' : needLogin ? '!' : page === 'closed' ? 'WAIT' : leftQueue ? 'IN' : ''
  const color = needLogin ? '#B12544' : text === 'IN' ? '#00785F' : '#97550D'
  const badge = Promise.all([
    chrome.action.setBadgeBackgroundColor({ tabId, color }),
    chrome.action.setBadgeText({ tabId, text }),
  ])
  let notice
  if (!repeat && alert === 'login')
    notice = notify(storageKey, 'Sign-in needed', 'Return to eStudent to check your session and sign in.')
  if (!repeat && alert === 'entry')
    notice = notify(
      storageKey,
      'Your queue screen changed',
      'Return to the same eStudent tab to check access.',
    )
  await Promise.all([badge, notice])
}

chrome.runtime.onMessage.addListener((message, sender) => {
  const tabId = sender.tab?.id
  if (
    tabId == null ||
    sender.id !== chrome.runtime.id ||
    sender.frameId !== 0 ||
    !sender.url?.startsWith('https://www38.polyu.edu.hk/eStudent/') ||
    message?.kind !== 'entry'
  )
    return
  const page = message.entry
  // Unknown intermediate pages must not erase a pending queue transition.
  if (page === 'queue' || page === 'expired' || page === 'login' || normal.has(page))
    run(() => observe(tabId, page))
})
chrome.tabs.onRemoved.addListener((tabId) => run(() => chrome.storage.session.remove(key(tabId))))
