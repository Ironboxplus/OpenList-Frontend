// What one group adds up to: how many files are in which state, bytes, speed,
// time left, whether it stalled, and which tier of the default order it is
// in. Pure except for the rate memory (old backends send no speed for copy /
// move / transfer tasks, so it is measured between polls).
import { mediaScanPending, type UnifiedTask } from "~/platform/contracts/task"
import { scanOutcome, type ScanOutcome } from "~/features/media/scan-outcome"
import type { Group } from "./grouping"
import { relative } from "./paths"

/** A finished operation stays in the main list this long, then folds into history. */
export const RECENT_MS = 10 * 60_000

export type FileState = "failed" | "running" | "queued" | "canceled" | "done"
export const FILE_STATES: readonly FileState[] = [
  "failed",
  "running",
  "queued",
  "canceled",
  "done",
]

export const fileStateOf = (t: UnifiedTask): FileState => {
  switch (t.state) {
    case "running":
    case "recovering":
    case "canceling":
      return "running"
    case "queued":
    case "waiting_retry":
      return "queued"
    case "failed":
      return "failed"
    case "canceled":
      return "canceled"
    default:
      return "done"
  }
}

/**
 * Bytes a file has delivered. Only a finished file counts in full and only a
 * running one counts part of itself: what a failed or canceled attempt sent
 * is not at the target (a retry starts from zero), and a waiting file has
 * sent nothing yet. So "sent" never goes backwards when failed files are
 * put back in the queue.
 */
export const bytesOf = (t: UnifiedTask): { done: number; total: number } => {
  const total = t.progress.bytesTotal ?? 0
  const s = fileStateOf(t)
  if (s === "done") return { done: total, total }
  if (s !== "running") return { done: 0, total }
  const done = t.progress.bytesDone ?? ((t.progress.percent ?? 0) / 100) * total
  return { done: Math.min(total, Math.max(0, done)), total }
}

export type Rates = (
  id: string,
  bytes: number,
  at: number,
  active: boolean,
) => number | undefined

/**
 * Speed of a group whose tasks report none: bytes moved between polls,
 * exponentially smoothed (60 % the last rate, 40 % the newest measure).
 */
export const createRates = (): Rates => {
  const seen = new Map<
    string,
    { bytes: number; at: number; rate: number | undefined }
  >()
  return (id, bytes, at, active) => {
    if (!active) {
      seen.delete(id)
      return undefined
    }
    const prev = seen.get(id)
    if (!prev) {
      seen.set(id, { bytes, at, rate: undefined })
      return undefined
    }
    if (at <= prev.at) return prev.rate
    const now = Math.max(0, (bytes - prev.bytes) / ((at - prev.at) / 1000))
    const rate = prev.rate === undefined ? now : prev.rate * 0.6 + now * 0.4
    seen.set(id, { bytes, at, rate })
    return rate
  }
}

export type Counts = Record<FileState, number>

const emptyCounts = (): Counts => ({
  done: 0,
  running: 0,
  queued: 0,
  failed: 0,
  canceled: 0,
})

/** Default order: 0 running, 1 needs the user, 2 waiting, 3 just ended, 4 history. */
export type Tier = 0 | 1 | 2 | 3 | 4

export interface Summary {
  counts: Counts
  total: number
  bytesDone: number
  bytesTotal: number
  /** Bytes per second while something runs; undefined while being measured. */
  speed?: number
  etaMs?: number
  /** Mean percent of the running files (drawn inside the running part). */
  runPct: number
  /** ms; for an old backend, when this page first saw the oldest member. */
  createdAt: number
  /** ms; undefined until a member has started. */
  startedAt?: number
  /** ms; undefined until every file has ended. */
  endedAt?: number
  /** ms since the stuck file last moved, when one is stuck. */
  staleSince?: number
  /** The stuck file. */
  current?: UnifiedTask
  media?: ScanOutcome
  mediaBusy: boolean
  needsAction: boolean
  active: boolean
  tier: Tier
  fraction: number
}

type Partial0 = Omit<
  Summary,
  "media" | "mediaBusy" | "needsAction" | "active" | "tier" | "fraction"
>

const finish = (g: Group, now: number, s: Partial0): Summary => {
  const media = g.mediaScan ? scanOutcome(g.mediaScan) : undefined
  const mediaBusy = !!g.mediaScan && mediaScanPending(g.mediaScan)
  const needsAction =
    s.counts.failed > 0 ||
    media?.kind === "unrecognized" ||
    media?.kind === "failed"
  // A running sync job is active even while no file is being sent: it may be
  // checking, packing or unpacking, or have just started (P1-3).
  const active =
    s.counts.running > 0 || mediaBusy || g.sync?.state === "running"
  const tier: Tier = active
    ? 0
    : needsAction
      ? 1
      : s.counts.queued > 0
        ? 2
        : s.endedAt !== undefined && now - s.endedAt <= RECENT_MS
          ? 3
          : 4
  const fraction =
    s.bytesTotal > 0
      ? s.bytesDone / s.bytesTotal
      : s.total > 0
        ? s.counts.done / s.total
        : 0
  return { ...s, media, mediaBusy, needsAction, active, tier, fraction }
}

const num = (v: unknown): number | undefined =>
  typeof v === "number" && Number.isFinite(v) ? v : undefined

const syncSummary = (g: Group, now: number): Summary => {
  const snap = g.sync!
  const st = snap.stats ?? {}
  const c = snap.counters ?? ({} as Partial<typeof snap.counters>)
  const running = snap.state === "running"
  const totalTransfers = num(st.totalTransfers) ?? 0
  const totalChecks = num(st.totalChecks) ?? 0
  const checkOnly = !totalTransfers && totalChecks > 0
  const total = checkOnly ? totalChecks : totalTransfers
  const counts = emptyCounts()
  counts.done = checkOnly ? (num(st.checks) ?? 0) : (num(st.transfers) ?? 0)
  const transferring = running ? (st.transferring ?? []) : []
  counts.running = transferring.length
  counts.failed = num(c.errors) ?? 0
  counts.queued = running
    ? Math.max(0, total - counts.done - counts.running - counts.failed)
    : 0
  if (!running && snap.state === "canceled")
    counts.canceled = Math.max(0, total - counts.done - counts.failed)
  const runPct =
    counts.running > 0
      ? transferring.reduce((s, f) => s + (f.percentage ?? 0), 0) /
        counts.running
      : 0
  const createdAt = Date.parse(snap.started_at)
  const endedAt = snap.ended_at ? Date.parse(snap.ended_at) : undefined
  const head = g.head
  return finish(g, now, {
    counts,
    total,
    bytesDone: num(st.bytes) ?? 0,
    bytesTotal: num(st.totalBytes) ?? 0,
    speed: running ? num(st.speed) : undefined,
    etaMs: running && num(st.eta) !== undefined ? st.eta! * 1000 : undefined,
    runPct,
    createdAt,
    startedAt: createdAt,
    endedAt: Number.isFinite(endedAt) ? endedAt : undefined,
    // a sync job's own stall (the store marks the job, not its files)
    staleSince:
      running && head?.stale ? Date.parse(head.progress.updatedAt) : undefined,
    current: undefined,
  })
}

export const summarize = (g: Group, now: number, rates: Rates): Summary => {
  if (g.kind === "sync" && g.sync) return syncSummary(g, now)
  const counts = emptyCounts()
  let bytesDone = 0
  let bytesTotal = 0
  // canceled files will not be sent: they are not part of the time left
  let bytesCanceled = 0
  let speed = 0
  let speedKnown = false
  let runPct = 0
  let staleSince: number | undefined
  let current: UnifiedTask | undefined
  let createdAt = Infinity
  let startedAt = Infinity
  let endedAt = -Infinity
  for (const t of g.members) {
    const c = Date.parse(t.createdAt)
    if (Number.isFinite(c)) createdAt = Math.min(createdAt, c)
    if (t.startedAt) startedAt = Math.min(startedAt, Date.parse(t.startedAt))
    if (t.endedAt) endedAt = Math.max(endedAt, Date.parse(t.endedAt))
  }
  for (const f of g.files) {
    const st = fileStateOf(f)
    counts[st]++
    const b = bytesOf(f)
    bytesDone += b.done
    bytesTotal += b.total
    if (st === "canceled") bytesCanceled += b.total
    if (st === "running") {
      runPct += f.progress.percent ?? 0
      if (f.progress.speedBytesPerSecond !== undefined) {
        speed += f.progress.speedBytesPerSecond
        speedKnown = true
      }
      if (f.stale) {
        const since = Date.parse(f.progress.updatedAt)
        if (staleSince === undefined || since < staleSince) {
          staleSince = since
          current = f
        }
      }
    }
  }
  const total = g.files.length
  const running = counts.running > 0
  const measured = speedKnown ? speed : rates(g.id, bytesDone, now, running)
  const finished = !running && counts.queued === 0
  return finish(g, now, {
    counts,
    total,
    bytesDone,
    bytesTotal,
    speed: running ? measured : undefined,
    etaMs:
      running && measured !== undefined && measured > 0
        ? (Math.max(0, bytesTotal - bytesCanceled - bytesDone) / measured) *
          1000
        : undefined,
    runPct: counts.running > 0 ? runPct / counts.running : 0,
    createdAt: Number.isFinite(createdAt) ? createdAt : now,
    startedAt: Number.isFinite(startedAt) ? startedAt : undefined,
    endedAt: finished && Number.isFinite(endedAt) ? endedAt : undefined,
    staleSince,
    current,
  })
}

/** A file's path inside its group (what the expanded list shows). */
export const relPath = (g: Group, t: UnifiedTask): string => {
  const p = t.source?.path ?? ""
  if (g.source.local) {
    return g.name && p.startsWith(g.name + "/") ? p.slice(g.name.length + 1) : p
  }
  if (g.kind === "offline" && t.type === "offline.transfer") {
    // the server's temp folder; a Windows server writes it with "\"
    const m = p.match(/[0-9a-f-]{36}[\\/](.*)$/i)
    return m ? m[1].replace(/\\/g, "/") : p
  }
  if (g.kind === "decompress") return p
  return g.source.path ? relative(p, g.source.path) : p
}
