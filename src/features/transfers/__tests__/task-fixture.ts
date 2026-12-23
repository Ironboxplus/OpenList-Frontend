// UnifiedTask builders for the grouping / summary / sorting tests. Times are
// milliseconds after T0.
import type {
  SyncSnapshot,
  TaskGroup,
  TaskState,
  UnifiedTask,
} from "~/platform/contracts/task"

export const T0 = Date.parse("2026-12-24T10:00:00Z")
export const iso = (ms: number) => new Date(T0 + ms).toISOString()

let seq = 0

/** The legacy list a task type comes from (adapter.ts TACHE_TYPES). */
const TACHE: Record<string, string> = {
  "file.upload": "upload",
  "file.copy": "copy",
  "file.move": "move",
  "offline.download": "offline_download",
  "offline.transfer": "offline_download_transfer",
  "archive.extract": "decompress",
  "archive.upload": "decompress_upload",
}

export interface TaskOpts {
  id?: string
  type: string
  src?: string
  dst?: string
  state?: TaskState
  /** created and started */
  at?: number
  /** not started yet (an old backend's waiting task) */
  notStarted?: boolean
  end?: number
  updated?: number
  group?: TaskGroup
  total?: number
  done?: number
  percent?: number
  speed?: number
  stale?: boolean
  name?: string
  mediaScan?: UnifiedTask["mediaScan"]
}

export const task = (o: TaskOpts): UnifiedTask => {
  const at = o.at ?? 0
  return {
    id: o.id ?? `t${++seq}`,
    type: o.type,
    state: o.state ?? "succeeded",
    phase: "",
    attempt: 1,
    maxAttempts: 1,
    retryable: false,
    source: o.src !== undefined ? { path: o.src } : undefined,
    destination: o.dst !== undefined ? { path: o.dst } : undefined,
    group: o.group,
    progress: {
      bytesTotal: o.total,
      bytesDone: o.done,
      percent: o.percent,
      speedBytesPerSecond: o.speed,
      updatedAt: iso(o.updated ?? o.end ?? at),
    },
    stale: o.stale,
    mediaScan: o.mediaScan,
    createdAt: iso(at),
    startedAt: o.notStarted ? undefined : iso(at),
    updatedAt: iso(o.updated ?? o.end ?? at),
    endedAt: o.end !== undefined ? iso(o.end) : undefined,
    version: 1,
    correlationId: "",
    legacy: {
      kind: "tache",
      tacheType: TACHE[o.type] ?? o.type,
      rawState: 0,
      name: o.name ?? "",
      done: o.end !== undefined,
    },
  }
}

export const syncTask = (
  id: string,
  src: string,
  dst: string,
  over: Partial<SyncSnapshot> = {},
): UnifiedTask => {
  const snapshot = {
    id,
    spec: { src, dst },
    state: "running",
    started_at: iso(0),
    counters: {},
    ...over,
  } as unknown as SyncSnapshot
  return {
    ...task({ id: `sync:${id}`, type: "sync.job", src, dst }),
    legacy: { kind: "sync", snapshot },
  }
}
