// The tasks as rows: grouped into operations, each with its summary. Shared by
// the Transfers page and the Task Center.
import { createMemo, createSignal, onCleanup, type Accessor } from "solid-js"
import type { UnifiedTask } from "~/platform/contracts/task"
import { groupTasks } from "../grouping"
import type { View } from "../sorting"
import { createRates, summarize } from "../summary"

export const createViews = (source: Accessor<readonly UnifiedTask[]>) => {
  const rates = createRates()
  const groups = createMemo(() => groupTasks(source()))
  // The time of the data, not of the clock: a speed measured between polls
  // must not be measured again (as zero) by a redraw that brought nothing new.
  const at = createMemo(() => {
    source()
    return Date.now()
  })
  const views = createMemo<View[]>(() => {
    const now = at()
    return groups().map((g) => ({ id: g.id, g, s: summarize(g, now, rates) }))
  })
  const byId = createMemo(() => new Map(views().map((v) => [v.id, v])))
  const rowWith = (match: (m: UnifiedTask) => boolean) =>
    views().find((v) => v.g.members.some(match))
  /**
   * The row a task belongs to, by the task's id here (`copy:abc`, `sync:j1`)
   * or, failing that, by the backend's own (`abc`, `j1`), which a link made
   * from the task API carries.
   */
  const viewOfTask = (taskId: string) =>
    rowWith((m) => m.id === taskId) ?? rowWith((m) => isBackendId(m, taskId))
  return { views, byId, viewOfTask }
}

/** Whether `id` is the backend's id of the task (adapter.ts prefixes it with its list). */
const isBackendId = (m: UnifiedTask, id: string): boolean =>
  m.legacy.kind === "tache"
    ? m.id === `${m.legacy.tacheType}:${id}`
    : m.legacy.kind === "sync" && m.legacy.snapshot.id === id

/** A clock for "3 min ago" and "stuck for 1 min": ticks every `ms`. */
export const createClock = (ms = 1000): Accessor<number> => {
  const [now, setNow] = createSignal(Date.now())
  const id = setInterval(() => setNow(Date.now()), ms)
  onCleanup(() => clearInterval(id))
  return now
}

/** The sync job a row stands for, if it is one. */
export const syncJobOf = (v: View): UnifiedTask | undefined =>
  v.g.kind === "sync"
    ? v.g.members.find((m) => m.legacy.kind === "sync")
    : undefined
