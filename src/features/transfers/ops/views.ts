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
  /** The row a task belongs to. */
  const viewOfTask = (taskId: string) =>
    views().find((v) => v.g.members.some((m) => m.id === taskId))
  return { views, byId, viewOfTask }
}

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
