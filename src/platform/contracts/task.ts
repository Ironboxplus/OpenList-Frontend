// Task / Progress / Error contract, copied from REFACTOR_PLAN §5.1.
// ObjectRef is the minimal form for now; `legacy` is a UI-batch-1 extension
// that disappears once the backend serves /api/tasks natively.

export type TaskState =
  | "queued"
  | "running"
  | "waiting_retry"
  | "recovering"
  | "canceling"
  | "canceled"
  | "failed"
  | "succeeded"
  | "partial_success"

export interface ObjectRef {
  path: string
  storage?: string
}

export interface TaskProgress {
  bytesDone?: number
  bytesTotal?: number
  itemsDone?: number
  itemsTotal?: number
  /** Sync only: files compared so far / expected, and entries listed. */
  checksDone?: number
  checksTotal?: number
  scanned?: number
  percent?: number
  speedBytesPerSecond?: number
  etaMs?: number
  updatedAt: string
}

export type ErrorCategory =
  | "network"
  | "timeout"
  | "canceled"
  | "auth"
  | "permission"
  | "validation"
  | "conflict"
  | "rate_limited"
  | "provider"
  | "driver"
  | "task"
  | "player"
  | "plugin"
  | "cluster"
  | "internal"

export interface UnifiedError {
  code: string
  category: ErrorCategory
  message: string
  retryable: boolean
  retryAfterMs?: number
  actions: string[]
  source?: string
  provider?: string
  httpStatus?: number
  requestId?: string
  correlationId?: string
  attempt?: number
  occurredAt: string
  details?: unknown
  causeChain?: string[]
}

/** Mirrors internal/syncjob Snapshot JSON (OP-sync feat/sync). */
export interface SyncSpec {
  mode: "copy" | "sync" | "bisync" | "check"
  src: string
  dst: string
  dry_run: boolean
  size_only: boolean
  track_renames: boolean
  resync: boolean
  force: boolean
  filters: string[]
  transfers: number
  checkers: number
  max_delete?: number
  /** Zip each directory's small files into packs at dst (copy / sync). */
  pack?: PackOptions
  /** Extract packs found at src (copy / sync); not combinable with pack. */
  unpack?: boolean
}

/** Mirrors internal/syncjob PackOptions; GET /admin/sync/pack_defaults has the defaults. */
export interface PackOptions {
  enabled: boolean
  threshold: number
  /** Absent on backends that pack per job instead of per folder. */
  min_files?: number
  max_pack_bytes: number
  store_suffixes?: string[]
}

/**
 * Mirrors internal/syncjob PackStats. Backends differ in which fields they
 * send (older: dirs, skipped_dirs, packs; job-level packs: small_files,
 * packs_written, packs_total, ...), so everything is optional and the UI
 * renders whatever is present.
 */
export interface PackStats {
  small_files?: number
  packed_files?: number
  /** Older backends call this `packs`. */
  packs?: number
  packs_written?: number
  packs_total?: number
  bytes_in?: number
  bytes_out?: number
  dead_removed?: number
  compacted_packs?: number
  /** A loose copy at dst that differs from the packed member; it was kept. */
  conflicts?: number
  loose_removed?: number
  v1_migrated_dirs?: number
  unpacked_files?: number
  unpacked_bytes?: number
  packs_fetched?: number
  packs_ranged?: number
}

export interface SyncCounters {
  match: number
  differ: number
  only_in_src: number
  only_in_dst: number
  errors: number
  uploaded: number
  uploaded_bytes: number
  rapid_uploads: number
  rapid_bytes: number
}

export type SyncEventKind =
  "only_in_src" | "only_in_dst" | "differ" | "error" | "uploaded" | "rapid"

export interface SyncEvent {
  time: string
  kind: SyncEventKind
  path: string
  size?: number
  error?: string
}

/** rclone core/stats entry for a file in flight. */
export interface SyncTransferring {
  name: string
  size: number
  bytes: number
  percentage: number
  speed: number
  speedAvg?: number
  eta?: number | null
}

export interface SyncStats {
  bytes?: number
  totalBytes?: number
  transfers?: number
  totalTransfers?: number
  checks?: number
  totalChecks?: number
  listed?: number
  speed?: number
  /** seconds; null/absent when unknown */
  eta?: number | null
  errors?: number
  deletes?: number
  renames?: number
  transferring?: SyncTransferring[]
  [k: string]: unknown
}

export interface SyncSnapshot {
  id: string
  spec: SyncSpec
  state: "running" | "succeeded" | "failed" | "canceled"
  error?: string
  started_at: string
  ended_at?: string
  counters: SyncCounters
  stats?: SyncStats
  /** "packing" / "unpacking" while small files are handled, then "transferring". */
  stage?: string
  pack_stats?: PackStats
  events?: SyncEvent[]
}

/**
 * `done` (tache only) records which legacy list the task came from: the
 * undone/done endpoints take different actions, so the UI must not guess.
 */
export type LegacyInfo =
  | {
      kind: "tache"
      tacheType: string
      rawState: number
      name: string
      done: boolean
    }
  | { kind: "sync"; snapshot: SyncSnapshot }
  /** A file this browser tab is uploading; `id` is the record's id in the local source. */
  | { kind: "upload_local"; id: string }

/**
 * The fields a newer backend adds to TaskInfo (GET /api/task/{type}/{undone,
 * done}) so the tasks of one user operation can be shown as one. All optional:
 * an older backend sends none of them.
 */
export interface TaskInfoGroupFields {
  /** Shared by every task one operation created (a folder copy, a batch upload). */
  group_id?: string
  group_name?: string
  /** Where the operation reads from; empty for offline downloads and uploads. */
  group_root?: string
  /** When the task was created (ISO 8601); a queued task has no start time yet. */
  created_at?: string
}

/**
 * The operation a task belongs to: from the backend's group fields, or for an
 * upload of this tab, from the batch of files dropped or picked together.
 * `root` is only ever where the operation reads from; `target` is where this
 * tab's batch goes (a server task tells it by its own destination).
 */
export interface TaskGroup {
  id: string
  name?: string
  root?: string
  target?: string
  /** A batch of this browser tab (the source is the user's computer). */
  local?: boolean
}

export interface UnifiedTask {
  id: string
  type: string
  state: TaskState
  phase: string
  parentId?: string
  groupId?: string
  group?: TaskGroup
  creatorId?: string
  ownerNode?: string
  attempt: number
  maxAttempts: number
  retryable: boolean
  source?: ObjectRef
  destination?: ObjectRef
  progress: TaskProgress
  checkpoint?: unknown
  error?: UnifiedError
  /**
   * When the task was created; from an old backend that does not say, when
   * this page first saw it. Never a start time: see `startedAt`.
   */
  createdAt: string
  startedAt?: string
  updatedAt: string
  endedAt?: string
  /**
   * Frontend-derived (the store, from `progress.updatedAt`): a running task
   * whose progress has not moved for STALE_MS. Not sent by any backend.
   */
  stale?: boolean
  /**
   * An offline download whose files landed in a video library: the scan that
   * adds them to it (backend TaskInfo.media_scan).
   */
  mediaScan?: MediaScanJob
  version: number
  correlationId: string
  legacy: LegacyInfo
}

/** A work a media scan added or changed (backend model.MediaScanJobItem). */
export interface MediaScanItem {
  id: number
  /** Path of the work's folder or file, as the server stores it. */
  path: string
  title: string
  is_folder: boolean
  /** False: the work still needs a look (the editor's "pending"). */
  recognized: boolean
}

export type MediaScanState =
  "queued" | "running" | "waiting" | "done" | "failed"

/**
 * An incremental scan of one folder of a video library: the target of a
 * finished offline download, or "Scan this folder" (backend model.MediaScanJob).
 */
export interface MediaScanJob {
  id: string
  media_type: string
  path: string
  state: MediaScanState
  attempt: number
  items: MediaScanItem[] | null
  error?: string
  created_at: string
  ended_at?: string
}

/** The scan has not ended yet (it may wait to look again). */
export const mediaScanPending = (j: MediaScanJob | undefined): boolean =>
  !!j &&
  (j.state === "queued" || j.state === "running" || j.state === "waiting")
