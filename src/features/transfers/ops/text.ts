// What the rows, the panels and the drawer print about an operation: numbers,
// durations, the one-line stats, the state chip's words. Pure but for `t`.
import { scanOutcomeText } from "~/features/media/scan-outcome"
import { formatBytes } from "../format"
import type { Group, Kind } from "../grouping"
import { basename } from "../paths"
import { fileStateOf, type FileState, type Summary } from "../summary"
import type { SortKey, View } from "../sorting"
import type { UnifiedTask } from "~/platform/contracts/task"
import { canRestart, canRetry } from "../staged"

export type T = (
  key: string,
  params?: Record<string, string | number>,
  fallback?: string,
) => string

const K = "transfers.ops."
export const tk = (
  t: T,
  key: string,
  params?: Record<string, string | number>,
) => t(K + key, params)

const pad2 = (n: number) => String(n).padStart(2, "0")

export const fmtInt = (n: number) => Math.round(n).toLocaleString("zh-CN")

export const fmtSpeed = (t: T, bps: number | undefined) =>
  bps === undefined
    ? tk(t, "stats.measuring")
    : tk(t, "stats.speed", { size: formatBytes(bps) })

/** 1 h 02 min / 16 min 05 s / 12 s */
export const fmtDuration = (t: T, ms: number | undefined) => {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return undefined
  const s = Math.round(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return tk(t, "dur.h", { h, m: pad2(m) })
  if (m > 0) return tk(t, "dur.m", { m, s: pad2(sec) })
  return tk(t, "dur.s", { s: sec })
}

export const fmtClock = (ts: number) => {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

/** "just now" / "5 min ago" / "3 h ago" / a date; `relative` says which form. */
export const fmtAgo = (
  t: T,
  ts: number | undefined,
  now: number,
): { text: string; relative: boolean } => {
  if (ts === undefined) return { text: "", relative: true }
  const d = now - ts
  if (d < 60_000) return { text: tk(t, "ago.now"), relative: true }
  if (d < 3_600_000)
    return {
      text: tk(t, "ago.min", { n: Math.floor(d / 60_000) }),
      relative: true,
    }
  if (d < 86_400_000)
    return {
      text: tk(t, "ago.hour", { n: Math.floor(d / 3_600_000) }),
      relative: true,
    }
  const day = new Date(ts)
  return {
    text: tk(t, "ago.date", {
      month: day.getMonth() + 1,
      day: day.getDate(),
      time: fmtClock(ts),
    }),
    relative: false,
  }
}

export const pct = (x: number) =>
  `${Math.floor(Math.min(1, Math.max(0, x)) * 100)}%`

export const filesIn = (g: Group, ...states: FileState[]) =>
  g.files.filter((f) => states.includes(fileStateOf(f)))

export const stalledFiles = (g: Group) => g.files.filter((f) => f.stale)

/** Failed files that can go back into the queue (a server-side upload cannot). */
export const retryableFailed = (g: Group) =>
  filesIn(g, "failed").filter(canRetry)

/** Stuck files that can be started over. */
export const restartableStalled = (g: Group) =>
  stalledFiles(g).filter(canRestart)

/** The row's title: a guess by time says which folder and how many. */
export const groupTitle = (t: T, g: Group) =>
  g.via === "time"
    ? tk(t, "title.time_batch", { dir: g.name, n: fmtInt(g.files.length) })
    : g.name

/** "18 / 48 files" (a single file says so; a check-only sync counts comparisons) */
export const fileCountText = (t: T, v: View) => {
  const { s, g } = v
  if (s.total === 1 && g.kind !== "sync") return tk(t, "count.single")
  if (g.kind === "sync" && g.sync?.spec.mode === "check")
    return tk(t, "count.checked", {
      done: fmtInt(s.counts.done),
      total: fmtInt(s.total),
    })
  return tk(t, "count.files", {
    done: fmtInt(s.counts.done),
    total: fmtInt(s.total),
  })
}

/**
 * bytes · speed · time left / how long it took and when it ended (each part
 * stays on one line; the row wraps between them)
 */
export const statsParts = (t: T, v: View, now: number): string[] => {
  const { s } = v
  const parts: string[] = []
  if (s.active) {
    if (s.bytesTotal > 0)
      parts.push(`${formatBytes(s.bytesDone)} / ${formatBytes(s.bytesTotal)}`)
    if (s.counts.running > 0) {
      parts.push(
        s.staleSince !== undefined && !s.speed
          ? tk(t, "stats.speed", { size: formatBytes(0) })
          : fmtSpeed(t, s.speed),
      )
      const eta = fmtDuration(t, s.etaMs)
      if (eta && s.staleSince === undefined)
        parts.push(tk(t, "stats.left", { eta }))
    }
    return parts
  }
  if (s.bytesTotal > 0) {
    // "X in all" only when every file arrived or none has; a batch that
    // ended with failed or canceled files says how much of it arrived
    parts.push(
      s.counts.done === s.total || s.bytesDone === 0
        ? tk(t, "stats.total", { size: formatBytes(s.bytesTotal) })
        : tk(t, "stats.sent", {
            done: formatBytes(s.bytesDone),
            total: formatBytes(s.bytesTotal),
          }),
    )
  }
  if (s.endedAt !== undefined) {
    if (s.startedAt !== undefined) {
      const took = fmtDuration(t, s.endedAt - s.startedAt)
      if (took) parts.push(tk(t, "stats.took", { d: took }))
    }
    const ago = fmtAgo(t, s.endedAt, now)
    parts.push(
      tk(t, ago.relative ? "stats.ended_rel" : "stats.ended_abs", {
        ago: ago.text,
      }),
    )
  } else if (s.counts.queued > 0 && s.counts.running === 0) {
    parts.push(tk(t, "stats.waiting_slot"))
  }
  return parts
}

export const statsText = (t: T, v: View, now: number) =>
  statsParts(t, v, now).join(" · ")

export const mediaText = (t: T, s: Summary) =>
  s.media ? scanOutcomeText(t, s.media) : undefined

export type PrimaryKey = "retry-failed" | "retry-stalled" | "correct"

/** The one button a row puts first, if anything waits for the user. */
export const primaryAction = (
  t: T,
  v: View,
):
  | {
      key: PrimaryKey
      label: string
      short: string
      tone: "danger" | "warning"
    }
  | undefined => {
  const { g, s } = v
  if (g.kind === "sync") return undefined
  const failed = retryableFailed(g).length
  if (failed > 0) {
    const label = tk(t, "primary.retry_failed", { n: fmtInt(failed) })
    return { key: "retry-failed", label, short: label, tone: "danger" }
  }
  if (s.staleSince !== undefined && restartableStalled(g).length > 0)
    return {
      key: "retry-stalled",
      label: tk(t, "primary.retry_stalled"),
      short: tk(t, "primary.retry_stalled_short"),
      tone: "warning",
    }
  if (s.media?.kind === "unrecognized") {
    const label = tk(t, "primary.correct")
    return { key: "correct", label, short: label, tone: "warning" }
  }
  return undefined
}

/**
 * The drawer's note on why files share one row. Only a guess needs one: an old
 * backend's uploads are joined by time alone, which can merge two separate
 * uploads. Every other grouping is what the user did, and says nothing.
 */
export const groupingNote = (t: T, g: Group) =>
  g.via === "time" ? tk(t, "grouping_note") : undefined

const storageOf = (p: string | undefined) => (p ? p.split("/")[1] : "")

/** "Folder uploaded from the browser", "Folder copy across storages", … */
export const kindText = (t: T, g: Group) => {
  const many = g.files.length > 1 || g.folders.length > 0
  switch (g.kind) {
    case "upload":
      // this tab's own uploads, or uploads the server queued as tasks
      return tk(
        t,
        g.via === "batch"
          ? many
            ? "kind_text.browser_folder"
            : "kind_text.browser"
          : many
            ? "kind_text.server_many"
            : "kind_text.server",
      )
    case "copy":
    case "move": {
      if (!many) return tk(t, `kind_text.${g.kind}_file`)
      const cross = storageOf(g.source.path) !== storageOf(g.target.path)
      return tk(t, `kind_text.${g.kind}_folder${cross ? "_cross" : ""}`)
    }
    case "offline":
      return tk(
        t,
        g.files.some((f) => f.type === "offline.transfer")
          ? "kind_text.offline_transfer"
          : "kind_text.offline",
      )
    case "decompress":
      return tk(t, "kind_text.decompress")
    case "sync":
      return tk(t, "kind_text.sync", {
        mode: g.sync ? tk(t, `sync_mode.${g.sync.spec.mode}`) : "",
      })
    default:
      return tk(t, "kind_text.other")
  }
}

export const kindLabel = (t: T, kind: Kind) => tk(t, `kind.${kind}.label`)
export const kindVerb = (t: T, kind: Kind) => tk(t, `kind.${kind}.verb`)

/** Where an operation reads from, as the route line writes it. */
export const sourceText = (t: T, g: Group) => {
  if (g.source.local)
    return tk(t, "route.local", {
      path:
        g.source.path || tk(t, "count.n_files", { n: fmtInt(g.files.length) }),
    })
  const p = g.source.path
  if (p.startsWith("magnet:")) return tk(t, "route.magnet")
  if (/^https?:\/\//.test(p)) {
    try {
      return new URL(p).host
    } catch {
      return p
    }
  }
  return p
}

export const sortText = (
  t: T,
  key: SortKey,
  part: "label" | "asc" | "desc" | "short_asc" | "short_desc",
) => tk(t, `sort.${key}.${part}`)

/** A file's name, for labels. */
export const fileName = (path: string) => basename(path) || path

export const searchHay = (v: View): string[] => [
  v.g.name,
  v.g.source.path,
  v.g.target.path,
  ...v.g.files.map((f: UnifiedTask) => f.source?.path ?? ""),
]
