import { useEffect, useMemo, useState, type RefObject } from 'react'
import { lookup, type Session } from './bridge'
import type { Catalog, Offering } from './site'

const changed = 'Results changed. Search again to refresh the list.'
async function navigate(session: Session, data: Catalog, to: number) {
  const from = data.pagination?.current
  if (!from) throw new Error(changed)
  const next = await lookup(session, { op: 'page', query: data.query, from, to })
  if (next.query !== data.query || next.pagination?.current !== to) throw new Error(changed)
  return next
}
// A sliding pager may expose only the adjacent numbers. Move through that
// window without guessing hidden JSF parameters or using a second tab.
async function reach(session: Session, data: Catalog, target: number, active: () => boolean) {
  let page = data
  while (page.pagination && page.pagination.current !== target) {
    if (!active()) throw new Error(changed)
    const { current, last } = page.pagination
    const to = target === 1 ? 1 : target > last ? current + 1 : target < current ? current - 1 : target
    page = await navigate(session, page, to)
  }
  return page
}
export async function goToResult(
  session: Session,
  query: string,
  target: number,
  code: string,
  group: string,
  active = () => true,
) {
  const page = await lookup(session, { op: 'catalog' })
  if (page.query !== query || !page.pagination) throw new Error(changed)
  const next = await reach(session, page, target, active)
  if (
    !active() ||
    !next.subjects.some((x) => x.code === code && x.groups.some((g) => g.group === group && !g.full))
  )
    throw new Error(changed)
}
type Batch = { query: string; all: Map<number, Offering[]>; problem?: string }
export function usePages(
  session: Session,
  source: Catalog | undefined,
  pause: RefObject<boolean>,
  lock: (v: boolean) => void,
  revision: RefObject<number>,
  expanded: boolean,
) {
  const [batch, setBatch] = useState<Batch>()
  const [progress, report] = useState('')
  const query = source?.pagination ? source.query : ''
  const { id, term, mode } = session
  useEffect(() => {
    if (!query || !source?.pagination) {
      setBatch(undefined)
      return
    }
    // Opening a saved plan should never navigate the portal or block Run.
    // Keep an already collected result when hiding and reopening the list.
    if (!expanded || batch?.query === query) return
    const origin = source.pagination.current
    const all = new Map<number, Offering[]>([[origin, source.subjects]])
    let active = true
    lock(true)
    pause.current = true
    revision.current++
    async function collect(start: Catalog) {
      let page = start
      const step = async (to: number) => {
        if (!active) throw new Error(changed)
        report('Reading ' + query + ' · page ' + to + ' of ' + Math.max(page.pagination!.last, to) + '…')
        page = await reach({ id, term, mode }, page, to, () => active)
        if (!active) throw new Error(changed)
        all.set(to, page.subjects)
      }
      try {
        if (origin !== 1) await step(1)
        while (page.pagination?.hasNext) {
          const n = page.pagination.current + 1
          // Skip the starting page only if the following number is on screen.
          await step(n === origin && n < page.pagination.last ? n + 1 : n)
        }
        if (page.pagination?.current !== origin) await step(origin)
        if (active) setBatch({ query, all })
      } catch (e) {
        if (active) setBatch({ query, all: new Map(), problem: (e as Error).message })
      } finally {
        if (active) {
          active = false
          report('')
          lock(false)
          pause.current = false
        }
      }
    }
    void collect(source)
    return () => {
      if (!active) return
      active = false
      pause.current = false
      report('')
      lock(false)
    }
  }, [id, mode, term, query, lock, pause, revision, expanded, batch?.query])
  // Filtering while typing only needs the combined list, not a fresh merge for every key.
  const result = useMemo(() => {
    if (!source?.pagination || batch?.query !== source.query) return { data: source }
    if (batch.problem) return { data: { ...source, subjects: [] }, problem: batch.problem }
    const pages = new Map(batch.all)
    pages.set(source.pagination.current, source.subjects)
    const combined = new Map<string, Offering>()
    for (const [, list] of [...pages].sort(([a], [b]) => a - b))
      for (const course of list) if (!combined.has(course.code)) combined.set(course.code, course)
    return {
      data: {
        ...source,
        pagination: { ...source.pagination, last: pages.size },
        subjects: [...combined.values()],
      },
    }
  }, [source, batch])
  return { ...result, progress }
}
