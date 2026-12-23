// The single polling service behind Transfers and the Task Center. The whole
// app has exactly one timer, owned by this store.
import { batch, createMemo, createRoot, createSignal, untrack } from "solid-js"
import {
  mediaScanPending,
  type SyncSnapshot,
  type UnifiedTask,
} from "~/platform/contracts/task"
import {
  isTacheType,
  mapLocalUpload,
  mapSyncSnapshot,
  mapTache,
  sectionOf,
  sortTasks,
  TACHE_OPS,
  TACHE_TYPES,
  tacheTypesOf,
  type FilterKey,
  type TacheRaw,
  type TacheType,
  type TaskAction,
} from "./adapter"
import type { SomeOp, SomeResult } from "./api"
import type { LocalUploads, UploadStatus } from "./local-uploads"
import { createStallTracker } from "./stall"
import {
  applyStaged,
  canRestart,
  canRetry,
  canStage,
  COMMIT_MS,
  type Staged,
  type StagedAction,
} from "./staged"

export const FAST_MS = 2000
export const SLOW_MS = 15000
/**
 * While a finished download's files are being added to the media library,
 * the done lists (where the download now is) are read this often, so the
 * outcome is told soon after the scan ends.
 */
export const MEDIA_MS = 5000
/** One done-list fetch per this many undone fetches. */
export const DONE_EVERY = 4

const SEEN_KEY = "transfers-seen-failed"
const SEEN_CAP = 500
/** A finished task older than this is history, not something that just happened. */
const RECENT_MS = 2 * 60 * 1000
/**
 * An older backend cannot restart a running task: it is canceled, and retried
 * once it has stopped, looked at this often, this many times.
 */
export const RESTART_POLL_MS = 1000
export const RESTART_POLLS = 10

interface Result<T> {
  code: number
  message: string
  data: T
}

export interface StoreDeps {
  fetchTache: (
    type: TacheType,
    done: boolean,
  ) => Promise<Result<TacheRaw[] | null>>
  postTache: (
    type: TacheType,
    action: TaskAction,
    tid?: string,
  ) => Promise<Result<unknown>>
  /**
   * The batch actions (`retry_some`, `cancel_some`, `delete_some`, and on a
   * newer backend `restart_some`). Without it each task is posted on its own.
   */
  postTacheSome?: (
    type: TacheType,
    op: SomeOp,
    ids: readonly string[],
  ) => Promise<SomeResult>
  fetchSyncList: () => Promise<Result<SyncSnapshot[] | null>>
  fetchSyncHistory: () => Promise<Result<SyncSnapshot[] | null>>
  fetchSyncJob: (id: string) => Promise<Result<SyncSnapshot>>
  cancelSync: (id: string) => Promise<Result<unknown>>
  isAdmin: () => boolean
  isHidden: () => boolean
  /** Uploads running in this tab; merged into the task list as they are. */
  localUploads?: Pick<
    LocalUploads,
    "list" | "restart" | "remove" | "clearFinished" | "cancel"
  >
  notifyError: (msg: string) => void
  info: (msg: string) => void
  now: () => Date
  storage: Pick<Storage, "getItem" | "setItem">
  /**
   * Called once per task when it finishes successfully while this store is
   * watching (tasks that were already finished at the first load are not
   * reported). The Files page uses it to refresh the open directory.
   */
  onSucceeded?: (task: UnifiedTask) => void
  /**
   * Called once per task that failed since the user last looked at the
   * failures (the same "unseen" the badge dot uses), unless it ended long ago.
   */
  onFailed?: (task: UnifiedTask) => void
  /**
   * Called when the media scan of a finished download starts ("started": seen
   * running after the first load) and when it ends ("ended"), once per scan
   * however many tasks share it. A scan already over at the first load is
   * history and not reported.
   */
  onMediaScan?: (task: UnifiedTask, phase: "started" | "ended") => void
}

export type SyncCapability = "unknown" | "yes" | "no"

const readSeen = (s: StoreDeps["storage"]): string[] => {
  try {
    const v = JSON.parse(s.getItem(SEEN_KEY) ?? "[]")
    return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []
  } catch {
    return []
  }
}

const emptyByType = () =>
  Object.fromEntries(
    TACHE_TYPES.map((t) => [t, [] as UnifiedTask[]]),
  ) as Record<TacheType, UnifiedTask[]>

export const createTransfersStore = (deps: StoreDeps) =>
  createRoot((dispose) => {
    const [undone, setUndone] = createSignal(emptyByType())
    const [done, setDone] = createSignal(emptyByType())
    const [syncTasks, setSyncTasks] = createSignal<UnifiedTask[]>([])
    const [history, setHistory] = createSignal<UnifiedTask[]>([])
    const [capability, setCapability] = createSignal<SyncCapability>("unknown")
    const [seen, setSeen] = createSignal(new Set(readSeen(deps.storage)))
    const [loaded, setLoaded] = createSignal(false)
    // Full snapshot (with events) of the sync job whose detail is open.
    const [detailId, setDetailId] = createSignal<string>()
    const [detail, setDetail] = createSignal<UnifiedTask>()
    const stall = createStallTracker()
    // When this page first saw each backend task: the creation time of a task
    // whose backend does not send one (it must not be "now" at every poll).
    const firstSeen = new Map<string, string>()
    // Actions shown before they are sent (see ./staged.ts).
    const [staged, setStaged] = createSignal<Staged[]>([])
    let stagedSeq = 0

    // Not polled: the source is reactive, so these follow the upload at once.
    const localTasks = createMemo(() =>
      (deps.localUploads?.list() ?? []).map(mapLocalUpload),
    )

    /** Every task as the server and this tab report it. */
    const rawTasks = createMemo(() => {
      const all: UnifiedTask[] = []
      const ids = new Set<string>()
      // A task can sit in both lists for one poll; the undone copy is fresher.
      for (const list of [
        ...Object.values(undone()),
        ...Object.values(done()),
        syncTasks(),
        localTasks(),
      ]) {
        for (const t of list) {
          if (ids.has(t.id)) continue
          ids.add(t.id)
          all.push(t)
        }
      }
      return all
    })
    /** ... drawn as the actions not yet sent will leave them. */
    const tasks = createMemo(() => sortTasks(applyStaged(rawTasks(), staged())))
    const activeCount = createMemo(
      () => tasks().filter((t) => sectionOf(t.state) === "active").length,
    )
    const failedIds = createMemo(() =>
      tasks()
        .filter((t) => t.state === "failed")
        .map((t) => t.id),
    )
    /** Downloads whose files are still being added to the media library. */
    const mediaPending = createMemo(
      () => tasks().filter((t) => mediaScanPending(t.mediaScan)).length,
    )
    const failedUnseenCount = createMemo(
      () => failedIds().filter((id) => !seen().has(id)).length,
    )

    // ---- completion detection ---------------------------------------------
    // A task counts as "just succeeded" the first time it is seen succeeded
    // after the initial load. Remembering reported ids makes it once per task
    // however many polls or lists it appears in.
    const lastState = new Map<string, string>()
    const reported = new Set<string>()
    let baselined = false
    const detectSucceeded = () => {
      const list = untrack(tasks)
      for (const t of list) {
        const prev = lastState.get(t.id)
        lastState.set(t.id, t.state)
        if (!baselined || t.state !== "succeeded" || prev === "succeeded")
          continue
        if (reported.has(t.id)) continue
        // A listing that failed on the first load can surface old finished
        // tasks later; only tasks that ended recently count as news. One
        // without an end time is news only when it was seen unfinished.
        const age = deps.now().getTime() - Date.parse(t.endedAt ?? "")
        if (Number.isFinite(age) ? age >= RECENT_MS : prev === undefined)
          continue
        reported.add(t.id)
        try {
          deps.onSucceeded?.(t)
        } catch {
          // a listener must not break polling
        }
      }
      baselined = true
    }

    // A failure counts as news while the user has not seen it (the badge dot)
    // and it is recent; the id is remembered so polls report it once.
    const failedReported = new Set<string>()
    const detectFailed = () => {
      for (const t of untrack(tasks)) {
        if (t.state !== "failed" || failedReported.has(t.id)) continue
        if (untrack(seen).has(t.id)) continue
        const age = deps.now().getTime() - Date.parse(t.endedAt ?? "")
        if (Number.isFinite(age) && age >= RECENT_MS) continue
        failedReported.add(t.id)
        try {
          deps.onFailed?.(t)
        } catch {
          // a listener must not break polling
        }
      }
    }

    // A scan is reported by its id: tasks that share one scan (two downloads
    // into one folder) are told once. One that was running at the first load
    // is told when it ends; one already over then is not told at all.
    const scanStarted = new Set<string>()
    const scanSeenRunning = new Set<string>()
    const scanEnded = new Set<string>()
    let scansBaselined = false
    const detectMediaScans = () => {
      for (const t of untrack(tasks)) {
        const job = t.mediaScan
        if (!job) continue
        const report = (phase: "started" | "ended") => {
          try {
            deps.onMediaScan?.(t, phase)
          } catch {
            // a listener must not break polling
          }
        }
        if (mediaScanPending(job)) {
          scanSeenRunning.add(job.id)
          if (scansBaselined && !scanStarted.has(job.id)) {
            scanStarted.add(job.id)
            report("started")
          }
          continue
        }
        if (scanEnded.has(job.id)) continue
        scanEnded.add(job.id)
        const age = deps.now().getTime() - Date.parse(job.ended_at ?? "")
        const news =
          scanSeenRunning.has(job.id) ||
          (scansBaselined && Number.isFinite(age) && age < RECENT_MS)
        if (news) report("ended")
      }
      scansBaselined = true
    }

    // ---- polling ----------------------------------------------------------
    let timer: ReturnType<typeof setTimeout> | undefined
    let started = false
    let viewers = 0
    let undoneSinceDone = DONE_EVERY - 1 // first fetch includes done
    let inflight: Promise<void> | undefined
    let rerun: { full: boolean } | undefined
    let infoLogged = false
    /** Bumped by reset() (logout): work begun before it is not applied after. */
    let resetGen = 0

    const interval = () =>
      viewers > 0 && activeCount() > 0
        ? FAST_MS
        : mediaPending() > 0
          ? MEDIA_MS
          : SLOW_MS

    const schedule = () => {
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (!started || deps.isHidden()) return
      timer = setTimeout(() => {
        timer = undefined
        void refresh({ full: false })
      }, interval())
    }

    const stampByType = (byType: Record<TacheType, UnifiedTask[]>) =>
      Object.fromEntries(
        TACHE_TYPES.map((type) => [type, byType[type].map(stall.stamp)]),
      ) as Record<TacheType, UnifiedTask[]>

    const seenAt = (id: string, now: Date) => {
      let at = firstSeen.get(id)
      if (at === undefined) {
        at = now.toISOString()
        firstSeen.set(id, at)
      }
      return at
    }
    const mapList = (
      type: TacheType,
      list: TacheRaw[] | null,
      isDone: boolean,
      now: Date,
    ) =>
      (list ?? []).map((raw) =>
        mapTache(raw, type, isDone, now, seenAt(`${type}:${raw.id}`, now)),
      )

    const fetchSide = async (isDone: boolean, now: Date) => {
      const results = await Promise.all(
        TACHE_TYPES.map(async (type) => {
          try {
            const resp = await deps.fetchTache(type, isDone)
            return resp.code === 200
              ? mapList(type, resp.data, isDone, now)
              : undefined
          } catch {
            return undefined
          }
        }),
      )
      const prev = isDone ? done() : undone()
      const next = { ...prev }
      TACHE_TYPES.forEach((type, i) => {
        // A failed type keeps its last good data instead of flashing empty.
        if (results[i]) next[type] = results[i]!
      })
      return next
    }

    /** The fresh sync tasks, or undefined when there are none to replace the old ones. */
    const fetchSync = async (now: Date) => {
      if (!deps.isAdmin() || capability() === "no") return undefined
      try {
        const resp = await deps.fetchSyncList()
        if (resp.code === 404 || resp.code === 405) {
          setCapability("no")
          setSyncTasks([])
          if (!infoLogged) {
            infoLogged = true
            deps.info("sync API not available on this backend; hiding sync UI")
          }
          return undefined
        }
        if (resp.code === 200) {
          setCapability("yes")
          return (resp.data ?? []).map((s) => mapSyncSnapshot(s, now))
        }
      } catch {
        // transient: keep what we have
      }
      return undefined
    }

    const fetchDetail = async (now: Date) => {
      const id = detailId()
      if (!id || capability() !== "yes") return
      try {
        const resp = await deps.fetchSyncJob(id)
        if (resp.code === 200 && detailId() === id) {
          setDetail(mapSyncSnapshot(resp.data, now))
        }
      } catch {
        // keep the previous detail
      }
    }

    const doRefresh = async (full: boolean) => {
      const gen = resetGen
      const now = deps.now()
      const nextUndone = await fetchSide(false, now)
      const before = new Set(
        Object.values(undone())
          .flat()
          .map((t) => t.id),
      )
      const after = new Set(
        Object.values(nextUndone)
          .flat()
          .map((t) => t.id),
      )
      // A task that left the undone list has moved to done: fetch done now so
      // it doesn't vanish until the next scheduled done poll.
      const vanished = [...before].some((id) => !after.has(id))
      let nextDone: ReturnType<typeof emptyByType> | undefined
      if (
        full ||
        vanished ||
        untrack(mediaPending) > 0 ||
        undoneSinceDone >= DONE_EVERY - 1
      ) {
        nextDone = await fetchSide(true, now)
        undoneSinceDone = 0
      } else {
        undoneSinceDone++
      }
      const nextSync = await fetchSync(now)
      // A sync job that left the running list is now history; reload it so
      // the finished job shows up without the user opening the sync filter.
      const syncGone =
        !!nextSync &&
        syncTasks().some((t) => !nextSync.some((n) => n.id === t.id))
      await fetchDetail(now)
      // what the last user's session fetched is not the next user's list
      if (gen !== resetGen) return
      // Every poll passes through the stall tracker once, here, so a task's
      // progress time and stale flag come from one place.
      stall.track(
        [...Object.values(nextUndone).flat(), ...(nextSync ?? syncTasks())],
        now.getTime(),
      )
      batch(() => {
        setUndone(stampByType(nextUndone))
        if (nextDone) setDone(nextDone)
        if (nextSync) setSyncTasks(nextSync.map(stall.stamp))
        else setSyncTasks((list) => list.map(stall.stamp))
        setDetail((d) => d && stall.stamp(d))
        setLoaded(true)
      })
      detectSucceeded()
      detectFailed()
      detectMediaScans()
      if (syncGone) void loadHistory()
    }

    const refresh = (opts: { full?: boolean } = {}): Promise<void> => {
      const full = opts.full ?? true
      if (inflight) {
        rerun = { full: full || !!rerun?.full }
        return inflight
      }
      inflight = doRefresh(full)
        .catch(() => {})
        .finally(() => {
          inflight = undefined
          const again = rerun
          rerun = undefined
          if (again) void refresh(again)
          else schedule()
        })
      return inflight
    }

    const onVisibility = () => {
      if (deps.isHidden()) {
        if (timer !== undefined) clearTimeout(timer)
        timer = undefined
        stall.pause(deps.now().getTime())
      } else if (started) {
        void refresh({ full: false })
      }
    }

    /** Begin polling; returns a stop function. Idempotent. */
    const start = (): (() => void) => {
      if (started) return () => {}
      started = true
      if (typeof document !== "undefined") {
        document.addEventListener("visibilitychange", onVisibility)
      }
      if (!deps.isHidden()) void refresh({ full: true })
      return stop
    }
    const stop = () => {
      started = false
      if (timer !== undefined) clearTimeout(timer)
      timer = undefined
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibility)
      }
    }

    /**
     * Declare that a view that wants fast updates (Transfers page, Task Center
     * drawer) is open. Returns a release function.
     */
    /**
     * Poll at the fast rate until the returned function is called. Reads no
     * signal on the caller's behalf: an effect that watches re-runs only for
     * what it reads itself.
     */
    const watch = (): (() => void) => {
      viewers++
      untrack(schedule)
      let released = false
      return () => {
        if (released) return
        released = true
        viewers--
        untrack(schedule)
      }
    }

    // ---- actions ----------------------------------------------------------
    const report = (resp: Result<unknown> | undefined, err?: unknown) => {
      if (err !== undefined) {
        deps.notifyError(err instanceof Error ? err.message : String(err))
        return false
      }
      if (!resp || resp.code !== 200) {
        deps.notifyError(resp?.message || `HTTP ${resp?.code ?? "error"}`)
        return false
      }
      return true
    }

    const act = async (
      taskId: string,
      action: TaskAction,
    ): Promise<boolean> => {
      const task = tasks().find((t) => t.id === taskId)
      if (!task) return false
      if (task.legacy.kind === "upload_local") {
        const local = deps.localUploads
        if (!local) return false
        if (action === "retry") return local.restart(task.legacy.id)
        if (action === "cancel") return local.cancel([task.legacy.id]) > 0
        if (action !== "delete") return false
        local.remove([task.legacy.id])
        return true
      }
      let ok: boolean
      try {
        if (task.legacy.kind === "sync") {
          ok = report(await deps.cancelSync(task.legacy.snapshot.id))
        } else {
          const type = task.legacy.tacheType
          ok = isTacheType(type)
            ? report(await deps.postTache(type, action, task.correlationId))
            : false
        }
      } catch (e) {
        ok = report(undefined, e)
      }
      await refresh({ full: true })
      return ok
    }

    const CLEARS: Partial<Record<TaskAction, UploadStatus[]>> = {
      clear_done: ["success", "error", "canceled"],
      clear_succeeded: ["success"],
    }
    /** The bulk actions the in-browser uploads can do themselves. */
    const bulkLocal = (action: TaskAction) => {
      const local = deps.localUploads
      if (!local) return
      const clears = CLEARS[action]
      if (clears) local.clearFinished(clears)
      else if (action === "retry_failed") {
        for (const u of local.list()) {
          if (u.status === "error" && u.retryable) local.restart(u.id)
        }
      }
    }

    /**
     * Bulk actions (clear / retry failed) over every type of a filter chip that
     * has the action: a server-side upload cannot be retried (the file came
     * through the request), so "retry failed" never reaches its endpoint.
     */
    const actBulk = async (
      key: FilterKey,
      action: TaskAction,
    ): Promise<boolean> => {
      let all = true
      if (key === "all" || key === "upload") bulkLocal(action)
      const types = tacheTypesOf(key).filter((t) =>
        TACHE_OPS[t].includes(action),
      )
      for (const type of types) {
        try {
          all = report(await deps.postTache(type, action)) && all
        } catch (e) {
          all = report(undefined, e) && all
        }
      }
      await refresh({ full: true })
      return all
    }

    // ---- staged actions: on screen now, sent after COMMIT_MS, undoable ------
    const stagedTimers = new Map<
      number,
      {
        timer: ReturnType<typeof setTimeout>
        settle: (o: StageOutcome) => void
      }
    >()
    const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

    // An action being sent when reset() comes stops at its next await: nothing
    // more of it reaches the server or the next user's list (P1-4).
    const ABANDONED = Symbol("reset")
    const alive = (gen: number) => {
      if (gen !== resetGen) throw ABANDONED
    }

    /**
     * One batch action on some tasks of one type. A backend without the batch
     * endpoints (or deps without them) gets one request per task; only
     * `restart_some` has no such way and answers "unsupported".
     */
    const some = async (
      type: TacheType,
      op: SomeOp,
      ids: string[],
      gen: number,
    ): Promise<SomeResult> => {
      if (deps.postTacheSome) {
        const res = await deps.postTacheSome(type, op, ids)
        alive(gen)
        if (res.kind !== "unsupported" || op === "restart_some") return res
      } else if (op === "restart_some") return { kind: "unsupported" }
      const single = op.slice(0, -"_some".length) as TaskAction
      const errors: Record<string, string> = {}
      for (const id of ids) {
        try {
          const r = await deps.postTache(type, single, id)
          if (r.code !== 200) errors[id] = r.message || `HTTP ${r.code}`
        } catch (e) {
          errors[id] = e instanceof Error ? e.message : String(e)
        }
        alive(gen)
      }
      return { kind: "ok", errors }
    }

    /** Tell what a batch action could not do; returns how many tasks it missed. */
    const missed = (res: SomeResult, asked: number): number => {
      if (res.kind === "error") {
        deps.notifyError(res.message)
        return asked
      }
      if (res.kind !== "ok") return 0
      const why = new Set(Object.values(res.errors))
      for (const msg of why) deps.notifyError(msg)
      return Object.keys(res.errors).length
    }

    /**
     * An older backend cannot restart a running task in one go: it is
     * canceled, and once it has stopped, retried. Returns how many had not
     * stopped in time (they stay canceled, to be retried by hand).
     */
    const restartByCancel = async (
      type: TacheType,
      ids: string[],
      gen: number,
    ): Promise<{ failed: number; notStopped: number }> => {
      const failed = missed(
        await some(type, "cancel_some", ids, gen),
        ids.length,
      )
      const key = (id: string) => `${type}:${id}`
      const state = (id: string) =>
        untrack(rawTasks).find((t) => t.id === key(id))?.state
      let stopped: string[] = []
      for (let i = 0; i < RESTART_POLLS; i++) {
        await sleep(RESTART_POLL_MS)
        alive(gen)
        await refresh({ full: true })
        alive(gen)
        stopped = ids.filter((id) => {
          const st = state(id)
          return st !== undefined && sectionOf(st) !== "active"
        })
        if (stopped.length === ids.length) break
      }
      const retried =
        stopped.length > 0
          ? missed(await some(type, "retry_some", stopped, gen), stopped.length)
          : 0
      return {
        failed: failed + retried,
        notStopped: ids.length - stopped.length,
      }
    }

    const commitStaged = async (seq: number): Promise<StageOutcome> => {
      stagedTimers.delete(seq)
      const gen = resetGen
      const s = untrack(staged).find((x) => x.seq === seq)
      const out: StageOutcome = { undone: false, failed: 0, notStopped: 0 }
      if (!s) return out
      const list = untrack(rawTasks).filter((t) => s.ids.has(t.id))
      const local = deps.localUploads
      const localIds = list.flatMap((t) =>
        t.legacy.kind === "upload_local" ? [t.legacy.id] : [],
      )
      if (local && localIds.length > 0) {
        if (s.action === "cancel") local.cancel(localIds)
        else if (s.action === "delete") local.remove(localIds)
        else for (const id of localIds) local.restart(id)
      }
      const byType = new Map<TacheType, UnifiedTask[]>()
      for (const t of list) {
        if (t.legacy.kind !== "tache" || !isTacheType(t.legacy.tacheType))
          continue
        const type = t.legacy.tacheType
        byType.set(type, [...(byType.get(type) ?? []), t])
      }
      // Logged out while this was being sent: the rest is not sent, and the
      // next user hears nothing of it.
      const abandoned = (): StageOutcome => ({
        undone: true,
        failed: 0,
        notStopped: 0,
      })
      try {
        for (const [type, ts] of byType) {
          const ids = (xs: UnifiedTask[]) => xs.map((t) => t.correlationId)
          if (s.action !== "retry") {
            const op = s.action === "cancel" ? "cancel_some" : "delete_some"
            out.failed += missed(await some(type, op, ids(ts), gen), ts.length)
            continue
          }
          // As the tasks are now, not when the user acted: in the five
          // seconds one may have come back to life or finished (P1-4), and
          // only one that has ended (and may) is retried.
          const ended = ts.filter(canRetry)
          const failed = ended.filter((t) => t.state === "failed")
          // A canceled task's context stays canceled: a plain retry fails at
          // once unless the backend allows retrying canceled tasks (off by
          // default), so it is restarted, which gives it a fresh one.
          const canceled = ended.filter((t) => t.state === "canceled")
          const stuck = ts.filter(canRestart)
          if (failed.length > 0)
            out.failed += missed(
              await some(type, "retry_some", ids(failed), gen),
              failed.length,
            )
          const restart = [...canceled, ...stuck]
          if (restart.length === 0) continue
          const res = await some(type, "restart_some", ids(restart), gen)
          if (res.kind !== "unsupported") {
            out.failed += missed(res, restart.length)
            continue
          }
          // An older backend: a canceled task can only be retried (it runs
          // where that backend allows retrying canceled tasks), a stuck one
          // is canceled first.
          if (canceled.length > 0)
            out.failed += missed(
              await some(type, "retry_some", ids(canceled), gen),
              canceled.length,
            )
          if (stuck.length === 0) continue
          const r = await restartByCancel(type, ids(stuck), gen)
          out.failed += r.failed
          out.notStopped += r.notStopped
        }
      } catch (e) {
        if (e === ABANDONED) return abandoned()
        report(undefined, e)
        out.failed += list.length
      }
      if (gen !== resetGen) return abandoned()
      await refresh({ full: true })
      if (gen !== resetGen) return abandoned()
      setStaged((xs) => xs.filter((x) => x.seq !== seq))
      return out
    }

    /**
     * Retry, cancel or remove tasks: the list shows it at once, the server is
     * told `delayMs` later unless `undo` comes first. Only the tasks the
     * action applies to are taken (see canStage); `count` says how many.
     */
    const stage = (
      action: StagedAction,
      taskIds: readonly string[],
      delayMs = COMMIT_MS,
    ): StagedHandle => {
      const current = untrack(tasks)
      const ids = new Set(
        taskIds.filter((id) => {
          const t = current.find((x) => x.id === id)
          return !!t && canStage(t, action)
        }),
      )
      if (ids.size === 0) {
        const none = { undone: false, failed: 0, notStopped: 0 }
        return { count: 0, undo: () => false, sent: Promise.resolve(none) }
      }
      const seq = ++stagedSeq
      setStaged((xs) => [...xs, { seq, action, ids, at: deps.now().getTime() }])
      let settle!: (o: StageOutcome) => void
      const sent = new Promise<StageOutcome>((r) => (settle = r))
      stagedTimers.set(seq, {
        timer: setTimeout(() => void commitStaged(seq).then(settle), delayMs),
        settle,
      })
      return {
        count: ids.size,
        undo: () => {
          const pending = stagedTimers.get(seq)
          if (pending === undefined) return false
          clearTimeout(pending.timer)
          stagedTimers.delete(seq)
          setStaged((xs) => xs.filter((x) => x.seq !== seq))
          settle({ undone: true, failed: 0, notStopped: 0 })
          return true
        },
        sent,
      }
    }

    /** Forget everything: used on logout so the next user starts clean. */
    const reset = () => {
      batch(() => {
        setUndone(emptyByType())
        setDone(emptyByType())
        setSyncTasks([])
        setHistory([])
        setDetail(undefined)
        setDetailId(undefined)
        setCapability("unknown")
        setLoaded(false)
      })
      undoneSinceDone = DONE_EVERY - 1
      infoLogged = false
      stall.clear()
      firstSeen.clear()
      // what is being sent stops at its next step; what waits is never sent
      resetGen++
      const waiting = [...stagedTimers.values()]
      stagedTimers.clear()
      for (const w of waiting) {
        clearTimeout(w.timer)
        w.settle({ undone: true, failed: 0, notStopped: 0 })
      }
      setStaged([])
      deps.localUploads?.clearFinished(["success", "error", "canceled"])
      lastState.clear()
      reported.clear()
      failedReported.clear()
      baselined = false
      scanStarted.clear()
      scanSeenRunning.clear()
      scanEnded.clear()
      scansBaselined = false
    }

    const markFailedSeen = () =>
      untrack(() => {
        const next = new Set([...seen(), ...failedIds()])
        const arr = [...next].slice(-SEEN_CAP)
        setSeen(new Set(arr))
        try {
          deps.storage.setItem(SEEN_KEY, JSON.stringify(arr))
        } catch {
          // seen-state just doesn't persist
        }
      })

    /**
     * Open (or with undefined, close) the sync job detail; fetches at once.
     * Asking again for the job already open does nothing: the detail it has
     * stays, and the next poll brings it up to date (P0-1: a row that asked
     * at every poll cleared it and fetched again, without end).
     */
    const openJob = (id: string | undefined) => {
      if (id === untrack(detailId)) return
      setDetail(undefined)
      setDetailId(id)
      if (id) void refresh({ full: false })
    }

    const loadHistory = async () => {
      if (!deps.isAdmin() || capability() === "no") return
      const gen = resetGen
      try {
        const resp = await deps.fetchSyncHistory()
        if (gen !== resetGen) return
        if (resp.code === 200) {
          const now = deps.now()
          setHistory((resp.data ?? []).map((s) => mapSyncSnapshot(s, now)))
        } else if (resp.code === 404 || resp.code === 405) {
          setCapability("no")
        } else {
          deps.notifyError(resp.message)
        }
      } catch (e) {
        report(undefined, e)
      }
    }

    return {
      tasks,
      stage,
      activeCount,
      mediaPending,
      failedUnseenCount,
      loaded,
      history,
      detail,
      openJob,
      syncAvailable: () => capability() === "yes",
      syncCapability: capability,
      refresh,
      act,
      actBulk,
      markFailedSeen,
      reset,
      loadHistory,
      start,
      stop,
      watch,
      dispose,
    }
  })

export type TransfersStore = ReturnType<typeof createTransfersStore>

/** What a staged action came to once it was sent (or taken back). */
export interface StageOutcome {
  undone: boolean
  /** Tasks the server said it could not act on (each reason was told). */
  failed: number
  /** Running tasks an older backend had not stopped in time to restart them. */
  notStopped: number
}

export interface StagedHandle {
  count: number
  /** Take the action back; false once it has been sent. */
  undo: () => boolean
  sent: Promise<StageOutcome>
}
