// An action on tasks shows at once and is sent only a moment later, so it can
// be taken back (the toast's Undo) before anything reaches the server. Until it
// is sent, and until the next poll after it, the store draws the tasks it
// touches as the action will leave them. Pure.
import type { UnifiedTask } from "~/platform/contracts/task"
import { sectionOf, TACHE_OPS, isTacheType } from "./adapter"

/** How long an action waits for an Undo before it is sent. */
export const COMMIT_MS = 5000

export type StagedAction = "retry" | "cancel" | "delete"

export interface Staged {
  seq: number
  action: StagedAction
  ids: ReadonlySet<string>
  /** ms: when the user acted (a canceled task ended then). */
  at: number
}

/** A task the user may start over: failed or canceled, of a type that can retry. */
export const canRetry = (t: UnifiedTask): boolean => {
  if (t.state !== "failed" && t.state !== "canceled") return false
  const lg = t.legacy
  if (lg.kind === "upload_local") return t.retryable
  if (lg.kind !== "tache" || !isTacheType(lg.tacheType)) return false
  return TACHE_OPS[lg.tacheType].includes("retry")
}

/**
 * A running task stuck for a minute that may be started over. A server-side
 * upload never can: the file it was sending came through the request.
 */
export const canRestart = (t: UnifiedTask): boolean => {
  if (t.state !== "running" || !t.stale) return false
  const lg = t.legacy
  if (lg.kind === "upload_local") return t.retryable
  if (lg.kind !== "tache" || !isTacheType(lg.tacheType)) return false
  return TACHE_OPS[lg.tacheType].includes("retry")
}

/** Whether `action` applies to the task (a sync job is acted on by its own page). */
export const canStage = (t: UnifiedTask, action: StagedAction): boolean => {
  if (t.legacy.kind === "sync") return false
  switch (action) {
    case "retry":
      return canRetry(t) || canRestart(t)
    case "cancel":
      return sectionOf(t.state) === "active" && t.state !== "canceling"
    case "delete":
      return sectionOf(t.state) !== "active"
  }
}

const requeued = (t: UnifiedTask): UnifiedTask => ({
  ...t,
  state: "queued",
  phase: "",
  error: undefined,
  stale: false,
  retryable: false,
  startedAt: undefined,
  endedAt: undefined,
  progress: {
    updatedAt: t.progress.updatedAt,
    percent: 0,
    bytesDone: 0,
    ...(t.progress.bytesTotal !== undefined
      ? { bytesTotal: t.progress.bytesTotal }
      : {}),
  },
})

const stopped = (t: UnifiedTask, at: number): UnifiedTask => {
  const progress = { ...t.progress }
  delete progress.speedBytesPerSecond
  delete progress.etaMs
  return {
    ...t,
    state: "canceled",
    stale: false,
    endedAt: new Date(at).toISOString(),
    progress,
  }
}

/** The tasks as the staged actions leave them (a later action on a task wins). */
export const applyStaged = (
  tasks: UnifiedTask[],
  staged: readonly Staged[],
): UnifiedTask[] => {
  if (staged.length === 0) return tasks
  const last = new Map<string, Staged>()
  for (const s of staged) for (const id of s.ids) last.set(id, s)
  const out: UnifiedTask[] = []
  for (const t of tasks) {
    const s = last.get(t.id)
    if (!s) out.push(t)
    else if (s.action === "retry") out.push(requeued(t))
    else if (s.action === "cancel") out.push(stopped(t, s.at))
    // delete: gone from the list
  }
  return out
}
