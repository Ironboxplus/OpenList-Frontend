// Phase 3B: the store behind the redesigned transfers page.
//  - an action shows at once and is sent COMMIT_MS later unless undone, with
//    the batch endpoints, and on an older backend without `restart_some` a
//    stuck task is canceled and then retried;
//  - a canceled task is restarted, not retried (its context stays canceled),
//    and only an older backend without `restart_some` gets retry_some for it;
//  - P1-2: "retry failed" over all types never posts to the upload endpoint
//    (a server-side upload cannot be retried);
//  - a waiting task's creation time stays put between polls (it was "now" at
//    every poll, so it rose to the top of a newest-first list);
//  - a task that turns up succeeded without an end time is news only if it
//    was seen unfinished (the age check was NaN and let it through).
import { createEffect, createRoot, onCleanup } from "solid-js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { TacheRaw, TacheType } from "../adapter"
import type { SomeOp, SomeResult } from "../api"
import { createLocalUploads } from "../local-uploads"
import { COMMIT_MS } from "../staged"
import {
  createTransfersStore,
  RESTART_POLL_MS,
  RESTART_POLLS,
  type StoreDeps,
} from "../store"

const raw = (over: Partial<TacheRaw> = {}): TacheRaw => ({
  id: "1",
  name: "copy [/a](/x) to [/b](/)",
  creator: "u",
  creator_role: 0,
  state: 1,
  status: "",
  progress: 10,
  start_time: "2026-10-08T09:59:00Z",
  end_time: null,
  total_bytes: 0,
  error: "",
  ...over,
})
const ok = <T>(data: T) => Promise.resolve({ code: 200, message: "ok", data })

/** A backend whose task lists the test edits; `some` answers the batch calls. */
const world = (
  lists: Partial<Record<TacheType, { undone: TacheRaw[]; done: TacheRaw[] }>>,
  over: Partial<StoreDeps> = {},
) => {
  const clock = { t: Date.parse("2026-10-08T10:00:00Z") }
  const some = vi.fn(
    async (
      _t: TacheType,
      _op: SomeOp,
      _ids: readonly string[],
    ): Promise<SomeResult> => ({
      kind: "ok",
      errors: {},
    }),
  )
  const deps: StoreDeps = {
    fetchTache: ((type: TacheType, done: boolean) =>
      ok(
        (lists[type] ?? { undone: [], done: [] })[done ? "done" : "undone"],
      )) as any,
    postTache: vi.fn(() => ok(null)) as any,
    postTacheSome: some,
    fetchSyncList: vi.fn(() => ok([])) as any,
    fetchSyncHistory: vi.fn(() => ok([])) as any,
    fetchSyncJob: vi.fn(() => ok(null)) as any,
    cancelSync: vi.fn(() => ok(null)) as any,
    isAdmin: () => false,
    isHidden: () => false,
    notifyError: vi.fn(),
    info: vi.fn(),
    now: () => new Date(clock.t),
    storage: { getItem: () => null, setItem: () => {} },
    ...over,
  }
  return { deps, some, clock, store: createTransfersStore(deps) }
}

const settle = () => vi.advanceTimersByTimeAsync(0)

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe("P1-2: retry failed over every type", () => {
  it("never posts retry_failed to the upload endpoint", async () => {
    const postTache = vi.fn(() => ok(null))
    const w = world({}, { postTache: postTache as any })
    await w.store.actBulk("all", "retry_failed")
    const types = postTache.mock.calls.map((c: any[]) => c[0])
    expect(types).not.toContain("upload")
    expect(types).toEqual([
      "copy",
      "move",
      "offline_download",
      "offline_download_transfer",
      "decompress",
      "decompress_upload",
    ])
    w.store.dispose()
  })

  it("the upload chip's retry failed asks the server nothing", async () => {
    const postTache = vi.fn(() => ok(null))
    const w = world({}, { postTache: postTache as any })
    await w.store.actBulk("upload", "retry_failed")
    expect(postTache).not.toHaveBeenCalled()
    w.store.dispose()
  })
})

describe("when a task was created", () => {
  it("a waiting task keeps the time it was first seen, poll after poll", async () => {
    const queued = raw({ id: "q", state: 0, start_time: null })
    const w = world({ copy: { undone: [queued], done: [] } })
    await w.store.refresh()
    const first = w.store.tasks()[0].createdAt
    expect(w.store.tasks()[0].startedAt).toBeUndefined()
    w.clock.t += 30_000
    await w.store.refresh()
    expect(w.store.tasks()[0].createdAt).toBe(first)
    w.store.dispose()
  })

  it("takes the backend's created_at and group when it sends them", async () => {
    const t = raw({
      id: "g",
      state: 0,
      start_time: null,
      created_at: "2026-10-08T08:00:00Z",
      group_id: "g-1",
      group_name: "photos",
      group_root: "/115/photos",
    })
    const w = world({ copy: { undone: [t], done: [] } })
    await w.store.refresh()
    expect(w.store.tasks()[0]).toMatchObject({
      createdAt: "2026-10-08T08:00:00Z",
      groupId: "g-1",
      group: { id: "g-1", name: "photos", root: "/115/photos" },
    })
    w.store.dispose()
  })
})

describe("a success without an end time", () => {
  it("is not news when it was never seen unfinished", async () => {
    const onSucceeded = vi.fn()
    const lists = { copy: { undone: [] as TacheRaw[], done: [] as TacheRaw[] } }
    let fail = true
    const w = world(lists, {
      onSucceeded,
      // the first load fails: the old success only turns up afterwards
      fetchTache: ((type: TacheType, done: boolean) =>
        fail
          ? Promise.resolve({ code: 500, message: "x", data: null })
          : ok(
              type === "copy" ? lists.copy[done ? "done" : "undone"] : [],
            )) as any,
    })
    await w.store.refresh()
    fail = false
    lists.copy.done = [raw({ id: "old", state: 2, end_time: null })]
    await w.store.refresh()
    expect(onSucceeded).not.toHaveBeenCalled()
    w.store.dispose()
  })

  it("is news when it was seen running", async () => {
    const onSucceeded = vi.fn()
    const lists = {
      copy: { undone: [raw({ id: "r" })], done: [] as TacheRaw[] },
    }
    const w = world(lists, { onSucceeded })
    await w.store.refresh()
    lists.copy = {
      undone: [],
      done: [raw({ id: "r", state: 2, end_time: null })],
    }
    await w.store.refresh()
    expect(onSucceeded).toHaveBeenCalledTimes(1)
    w.store.dispose()
  })
})

describe("staged actions", () => {
  const failed = (id: string) =>
    raw({ id, state: 7, error: "boom", end_time: "2026-10-08T09:59:30Z" })

  it("a cancel shows at once and is sent COMMIT_MS later", async () => {
    const w = world({
      copy: { undone: [raw({ id: "a" }), raw({ id: "b" })], done: [] },
    })
    await w.store.refresh()
    const h = w.store.stage("cancel", ["copy:a", "copy:b"])
    expect(h.count).toBe(2)
    expect(w.store.tasks().map((t) => t.state)).toEqual([
      "canceled",
      "canceled",
    ])
    await vi.advanceTimersByTimeAsync(COMMIT_MS - 1)
    expect(w.some).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(w.some).toHaveBeenCalledWith("copy", "cancel_some", ["a", "b"])
    expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 0 })
    w.store.dispose()
  })

  it("Undo puts the tasks back and sends nothing", async () => {
    const w = world({ copy: { undone: [], done: [failed("f")] } })
    await w.store.refresh()
    const h = w.store.stage("retry", ["copy:f"])
    expect(w.store.tasks()[0].state).toBe("queued")
    expect(h.undo()).toBe(true)
    expect(w.store.tasks()[0].state).toBe("failed")
    await vi.advanceTimersByTimeAsync(COMMIT_MS * 2)
    expect(w.some).not.toHaveBeenCalled()
    expect((await h.sent).undone).toBe(true)
    w.store.dispose()
  })

  it("Undo after it was sent does nothing", async () => {
    const w = world({ copy: { undone: [], done: [failed("f")] } })
    await w.store.refresh()
    const h = w.store.stage("retry", ["copy:f"])
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    expect(h.undo()).toBe(false)
    expect(w.some).toHaveBeenCalledWith("copy", "retry_some", ["f"])
    w.store.dispose()
  })

  it("a removed record leaves the list at once and delete_some follows", async () => {
    const done = raw({ id: "d", state: 2, end_time: "2026-10-08T09:59:30Z" })
    const w = world({ copy: { undone: [], done: [done] } })
    await w.store.refresh()
    w.store.stage("delete", ["copy:d"])
    expect(w.store.tasks()).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    expect(w.some).toHaveBeenCalledWith("copy", "delete_some", ["d"])
    w.store.dispose()
  })

  it("a failed server-side upload cannot be retried: nothing is staged", async () => {
    const up = raw({
      id: "u",
      name: "upload a.bin to [/x](/)",
      state: 7,
      error: "x",
    })
    const w = world({ upload: { undone: [], done: [up] } })
    await w.store.refresh()
    expect(w.store.stage("retry", ["upload:u"]).count).toBe(0)
    w.store.dispose()
  })

  it("tells the reasons the server gave for what it could not do", async () => {
    const w = world({ copy: { undone: [], done: [failed("f")] } })
    w.some.mockResolvedValue({ kind: "ok", errors: { f: "task not found" } })
    await w.store.refresh()
    const h = w.store.stage("retry", ["copy:f"])
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    expect((await h.sent).failed).toBe(1)
    expect(w.deps.notifyError).toHaveBeenCalledWith("task not found")
    w.store.dispose()
  })

  it("without the batch endpoints each task is posted on its own", async () => {
    const postTache = vi.fn(() => ok(null))
    const w = world(
      { copy: { undone: [], done: [failed("f"), failed("g")] } },
      { postTache: postTache as any, postTacheSome: undefined },
    )
    await w.store.refresh()
    w.store.stage("retry", ["copy:f", "copy:g"])
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    expect(postTache.mock.calls).toEqual([
      ["copy", "retry", "f"],
      ["copy", "retry", "g"],
    ])
    w.store.dispose()
  })

  it("browser uploads are stopped, restarted and dropped by the tab itself", async () => {
    const local = createLocalUploads(() => Date.parse("2026-10-08T10:00:00Z"))
    const w = world({}, { localUploads: local })
    const file = {
      name: "a",
      path: "a",
      size: 1,
      progress: 0,
      speed: 0,
      status: "pending" as const,
    }
    const a = local.add(file, "/a", vi.fn())
    const b = local.add(file, "/b", vi.fn())
    const signal = local.begin(a)!
    local.update(a, "status", "uploading")
    w.store.stage("cancel", [`upload_local:${a}`, `upload_local:${b}`])
    // shown at once; the request is stopped only when it is sent
    expect(w.store.tasks().every((t) => t.state === "canceled")).toBe(true)
    expect(signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    expect(signal.aborted).toBe(true)
    expect(local.list().map((u) => u.status)).toEqual(["canceled", "canceled"])
    w.store.dispose()
  })

  describe("a stuck task", () => {
    // a running copy whose progress does not move for over a minute
    const stuck = async (w: ReturnType<typeof world>) => {
      await w.store.refresh()
      w.clock.t += 61_000
      await w.store.refresh()
      expect(w.store.tasks()[0].stale).toBe(true)
    }

    it("is restarted in one call on a newer backend", async () => {
      const w = world({ copy: { undone: [raw({ id: "s" })], done: [] } })
      await stuck(w)
      const h = w.store.stage("retry", ["copy:s"])
      expect(h.count).toBe(1)
      await vi.advanceTimersByTimeAsync(COMMIT_MS)
      expect(w.some.mock.calls.map((c) => c[1])).toEqual(["restart_some"])
      w.store.dispose()
    })

    it("an older backend: canceled, then retried once it has stopped", async () => {
      const lists = {
        copy: { undone: [raw({ id: "s" })], done: [] as TacheRaw[] },
      }
      const w = world(lists)
      w.some.mockImplementation(async (_t, op) => {
        if (op === "restart_some") return { kind: "unsupported" }
        if (op === "cancel_some")
          lists.copy = {
            undone: [],
            done: [
              raw({ id: "s", state: 4, end_time: "2026-10-08T10:01:01Z" }),
            ],
          }
        return { kind: "ok", errors: {} }
      })
      await stuck(w)
      const h = w.store.stage("retry", ["copy:s"])
      await vi.advanceTimersByTimeAsync(COMMIT_MS + RESTART_POLL_MS * 2)
      expect(w.some.mock.calls.map((c) => [c[1], c[2]])).toEqual([
        ["restart_some", ["s"]],
        ["cancel_some", ["s"]],
        ["retry_some", ["s"]],
      ])
      expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 0 })
      w.store.dispose()
    })

    it("an older backend that does not stop it in time: it is said, not retried", async () => {
      const w = world({ copy: { undone: [raw({ id: "s" })], done: [] } })
      w.some.mockImplementation(async (_t, op) =>
        op === "restart_some"
          ? { kind: "unsupported" }
          : { kind: "ok", errors: {} },
      )
      await stuck(w)
      const h = w.store.stage("retry", ["copy:s"])
      await vi.advanceTimersByTimeAsync(
        COMMIT_MS + RESTART_POLL_MS * (RESTART_POLLS + 1),
      )
      expect(w.some.mock.calls.map((c) => c[1])).toEqual([
        "restart_some",
        "cancel_some",
      ])
      expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 1 })
      w.store.dispose()
    })
  })

  // A canceled task's context stays canceled: retry_some fails it at once on
  // a backend that does not allow retrying canceled tasks (the default), so
  // it is restarted, which gives it a fresh one.
  describe("a canceled task", () => {
    const canceled = (id: string) =>
      raw({ id, state: 4, end_time: "2026-10-08T09:59:30Z" })

    it("is restarted on a newer backend, never retried", async () => {
      const w = world({ copy: { undone: [], done: [canceled("c")] } })
      await w.store.refresh()
      const h = w.store.stage("retry", ["copy:c"])
      expect(h.count).toBe(1)
      await vi.advanceTimersByTimeAsync(COMMIT_MS)
      expect(w.some.mock.calls.map((c) => [c[1], c[2]])).toEqual([
        ["restart_some", ["c"]],
      ])
      expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 0 })
      w.store.dispose()
    })

    it("a failed one beside it is still retried; a stuck one shares its restart", async () => {
      const w = world({
        copy: {
          undone: [raw({ id: "s" })],
          done: [failed("f"), canceled("c")],
        },
      })
      await w.store.refresh()
      w.clock.t += 61_000
      await w.store.refresh()
      const h = w.store.stage("retry", ["copy:s", "copy:f", "copy:c"])
      expect(h.count).toBe(3)
      await vi.advanceTimersByTimeAsync(COMMIT_MS)
      expect(w.some.mock.calls.map((c) => [c[1], c[2]])).toEqual([
        ["retry_some", ["f"]],
        ["restart_some", ["c", "s"]],
      ])
      expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 0 })
      w.store.dispose()
    })

    it("an older backend: it is retried, a stuck one canceled and then retried", async () => {
      const lists = {
        copy: { undone: [raw({ id: "s" })], done: [canceled("c")] },
      }
      const w = world(lists)
      w.some.mockImplementation(async (_t, op) => {
        if (op === "restart_some") return { kind: "unsupported" }
        if (op === "cancel_some")
          lists.copy = {
            undone: [],
            done: [
              canceled("c"),
              raw({ id: "s", state: 4, end_time: "2026-10-08T10:01:01Z" }),
            ],
          }
        return { kind: "ok", errors: {} }
      })
      await w.store.refresh()
      w.clock.t += 61_000
      await w.store.refresh()
      const h = w.store.stage("retry", ["copy:s", "copy:c"])
      expect(h.count).toBe(2)
      await vi.advanceTimersByTimeAsync(COMMIT_MS + RESTART_POLL_MS * 2)
      expect(w.some.mock.calls.map((c) => [c[1], c[2]])).toEqual([
        ["restart_some", ["c", "s"]],
        ["retry_some", ["c"]],
        ["cancel_some", ["s"]],
        ["retry_some", ["s"]],
      ])
      expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 0 })
      w.store.dispose()
    })
  })
})

describe("P1-4: a retry is sent for the tasks as they are then", () => {
  const failed = (id: string) =>
    raw({ id, state: 7, error: "boom", end_time: "2026-10-08T09:59:30Z" })

  it("skips a task that came back to life or finished in the five seconds", async () => {
    const lists = {
      copy: {
        undone: [] as TacheRaw[],
        done: [failed("back"), failed("ok"), failed("still")],
      },
    }
    const w = world(lists)
    await w.store.refresh()
    const h = w.store.stage("retry", ["copy:back", "copy:ok", "copy:still"])
    expect(h.count).toBe(3)
    // someone else retried "back" (it runs again) and "ok" ended well
    lists.copy = {
      undone: [raw({ id: "back" })],
      done: [
        raw({ id: "ok", state: 2, end_time: "2026-10-08T10:00:02Z" }),
        failed("still"),
      ],
    }
    await w.store.refresh()
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    expect(w.some.mock.calls.map((c) => [c[1], c[2]])).toEqual([
      ["retry_some", ["still"]],
    ])
    expect(await h.sent).toEqual({ undone: false, failed: 0, notStopped: 0 })
    w.store.dispose()
  })
})

describe("logging out", () => {
  it("drops the actions not yet sent, and says they were not", async () => {
    const w = world({ copy: { undone: [raw({ id: "a" })], done: [] } })
    await w.store.refresh()
    const h = w.store.stage("cancel", ["copy:a"])
    w.store.reset()
    expect(await h.sent).toEqual({ undone: true, failed: 0, notStopped: 0 })
    await vi.advanceTimersByTimeAsync(COMMIT_MS * 2)
    expect(w.some).not.toHaveBeenCalled()
    await settle()
    w.store.dispose()
  })

  it("stops an older backend's restart half way: nothing is retried, nothing told", async () => {
    const lists = {
      copy: { undone: [raw({ id: "s" })], done: [] as TacheRaw[] },
    }
    const w = world(lists)
    w.some.mockImplementation(async (_t, op) => {
      if (op === "restart_some") return { kind: "unsupported" }
      if (op === "cancel_some")
        lists.copy = {
          undone: [],
          done: [raw({ id: "s", state: 4, end_time: "2026-10-08T10:01:01Z" })],
        }
      return { kind: "ok", errors: {} }
    })
    await w.store.refresh()
    w.clock.t += 61_000
    await w.store.refresh()
    const h = w.store.stage("retry", ["copy:s"])
    await vi.advanceTimersByTimeAsync(COMMIT_MS)
    // canceled; it waits to see the task stop, and the user logs out
    expect(w.some.mock.calls.map((c) => c[1])).toEqual([
      "restart_some",
      "cancel_some",
    ])
    const fetches = vi.fn(w.deps.fetchTache)
    w.deps.fetchTache = fetches
    w.store.reset()
    await vi.advanceTimersByTimeAsync(RESTART_POLL_MS * (RESTART_POLLS + 1))
    expect(w.some.mock.calls.map((c) => c[1])).toEqual([
      "restart_some",
      "cancel_some",
    ])
    expect(fetches).not.toHaveBeenCalled()
    expect(await h.sent).toEqual({ undone: true, failed: 0, notStopped: 0 })
    expect(w.store.tasks()).toEqual([])
    w.store.dispose()
  })

  it("a list fetched before the logout is not shown after it", async () => {
    let answer!: () => void
    const w = world(
      { copy: { undone: [raw({ id: "a" })], done: [] } },
      {
        fetchSyncList: vi.fn(
          () =>
            new Promise((r) => {
              answer = () => r({ code: 200, message: "ok", data: [] })
            }),
        ) as any,
        isAdmin: () => true,
      },
    )
    const done = w.store.refresh()
    await vi.waitFor(() => expect(w.deps.fetchSyncList).toHaveBeenCalled())
    w.store.reset()
    answer()
    await done
    expect(w.store.tasks()).toEqual([])
    expect(w.store.loaded()).toBe(false)
    w.store.dispose()
  })
})

describe("P0-1: the open sync job", () => {
  const snap = (id: string) => ({
    id,
    spec: { src: "/115/a", dst: "/s3/b" },
    state: "running",
    started_at: "2026-10-08T09:59:00Z",
    counters: {},
  })

  it("asking for the job already open neither clears its detail nor fetches again", async () => {
    const fetchSyncJob = vi.fn((id: string) => ok(snap(id)))
    const w = world(
      {},
      {
        isAdmin: () => true,
        fetchSyncList: vi.fn(() => ok([snap("j")])) as any,
        fetchSyncJob: fetchSyncJob as any,
      },
    )
    await w.store.refresh()
    expect(w.store.syncAvailable()).toBe(true)
    w.store.openJob("j")
    await vi.waitFor(() => expect(w.store.detail()?.id).toBe("sync:j"))
    expect(fetchSyncJob).toHaveBeenCalledTimes(1)
    const d = w.store.detail()
    // a row re-asking at every poll (P0-1) changes nothing
    for (let i = 0; i < 5; i++) {
      w.store.openJob("j")
      expect(w.store.detail()).toBe(d)
    }
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchSyncJob).toHaveBeenCalledTimes(1)
    expect(w.store.detail()).toBe(d)
    // another job: the old detail goes, the new one is fetched
    w.store.openJob("k")
    expect(w.store.detail()).toBeUndefined()
    await vi.waitFor(() => expect(w.store.detail()?.id).toBe("sync:k"))
    expect(fetchSyncJob).toHaveBeenLastCalledWith("k")
    // closed
    w.store.openJob(undefined)
    expect(w.store.detail()).toBeUndefined()
    w.store.openJob(undefined)
    await settle()
    expect(fetchSyncJob).toHaveBeenCalledTimes(2)
    w.store.dispose()
  })
})

describe("P1-4: watch() inside an effect", () => {
  it("does not make the effect follow the store's own signals", async () => {
    const w = world({ copy: { undone: [], done: [] } })
    const stop = w.store.start()
    await settle()
    let runs = 0
    const dispose = createRoot((d) => {
      createEffect(() => {
        runs++
        const release = w.store.watch()
        onCleanup(release)
      })
      return d
    })
    expect(runs).toBe(1)
    // something starts running: the store's active count changes, and the
    // interval it reads while scheduling with it
    w.deps.fetchTache = ((type: TacheType, done: boolean) =>
      ok(type === "copy" && !done ? [raw()] : [])) as any
    await w.store.refresh()
    await settle()
    expect(w.store.activeCount()).toBe(1)
    expect(runs).toBe(1)
    dispose()
    stop()
    w.store.dispose()
  })
})
