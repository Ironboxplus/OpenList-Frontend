// What a group adds up to: bytes, speed (measured and smoothed where an old
// backend sends none), time left, stalls, and its tier in the default order.
import { describe, expect, it } from "vitest"
import { groupTasks, type Group } from "../grouping"
import {
  bytesOf,
  createRates,
  fileStateOf,
  RECENT_MS,
  relPath,
  summarize,
} from "../summary"
import { T0, syncTask, task } from "./task-fixture"

const one = (...tasks: Parameters<typeof task>[0][]): Group => {
  const gs = groupTasks(tasks.map(task))
  expect(gs).toHaveLength(1)
  return gs[0]
}
const noRates = () => undefined

describe("bytesOf", () => {
  it("counts a finished file in full, a running one in part, the rest as nothing sent", () => {
    const f = (state: Parameters<typeof task>[0]["state"], o = {}) =>
      bytesOf(task({ type: "file.copy", state, total: 100, done: 40, ...o }))
    expect(f("succeeded")).toEqual({ done: 100, total: 100 })
    expect(f("running")).toEqual({ done: 40, total: 100 })
    // a retry starts from zero: what a failed attempt sent is not counted
    expect(f("failed")).toEqual({ done: 0, total: 100 })
    expect(f("canceled")).toEqual({ done: 0, total: 100 })
    expect(f("queued")).toEqual({ done: 0, total: 100 })
  })

  it("reads a running file's share from its percent, kept within its size", () => {
    expect(
      bytesOf(
        task({ type: "file.copy", state: "running", total: 200, percent: 25 }),
      ),
    ).toEqual({ done: 50, total: 200 })
    expect(
      bytesOf(
        task({ type: "file.copy", state: "running", total: 100, done: 150 }),
      ),
    ).toEqual({ done: 100, total: 100 })
  })

  it("files the states the way the counts do", () => {
    expect(fileStateOf(task({ type: "x", state: "canceling" }))).toBe("running")
    expect(fileStateOf(task({ type: "x", state: "waiting_retry" }))).toBe(
      "queued",
    )
    expect(fileStateOf(task({ type: "x", state: "partial_success" }))).toBe(
      "done",
    )
  })
})

describe("createRates (old backends send no speed for copies)", () => {
  it("measures between polls, then smooths: 60 % the last rate, 40 % the new", () => {
    const rate = createRates()
    expect(rate("g", 0, 0, true)).toBeUndefined()
    expect(rate("g", 1000, 1000, true)).toBe(1000)
    // 3000 B/s measured: 0.6 × 1000 + 0.4 × 3000
    expect(rate("g", 4000, 2000, true)).toBeCloseTo(1800)
    // the same poll again changes nothing
    expect(rate("g", 9999, 2000, true)).toBeCloseTo(1800)
  })

  it("never goes negative, and starts over once the group stops running", () => {
    const rate = createRates()
    rate("g", 5000, 0, true)
    expect(rate("g", 1000, 1000, true)).toBe(0)
    expect(rate("g", 1000, 2000, false)).toBeUndefined()
    expect(rate("g", 2000, 3000, true)).toBeUndefined()
  })

  it("keeps each group's own measure", () => {
    const rate = createRates()
    rate("a", 0, 0, true)
    rate("b", 0, 0, true)
    expect(rate("a", 500, 1000, true)).toBe(500)
    expect(rate("b", 2000, 1000, true)).toBe(2000)
  })
})

describe("summarize", () => {
  it("adds up the files, and takes the speed they report", () => {
    const g = one(
      {
        id: "a",
        type: "file.upload",
        dst: "/up",
        state: "running",
        total: 1000,
        done: 250,
        percent: 25,
        speed: 100,
      },
      {
        id: "b",
        type: "file.upload",
        dst: "/up",
        at: 10,
        state: "succeeded",
        total: 1000,
        end: 500,
      },
      {
        id: "c",
        type: "file.upload",
        dst: "/up",
        at: 20,
        state: "canceled",
        total: 500,
      },
    )
    const s = summarize(g, T0 + 1000, noRates)
    expect(s.counts).toEqual({
      done: 1,
      running: 1,
      queued: 0,
      failed: 0,
      canceled: 1,
    })
    expect(s.total).toBe(3)
    expect(s.bytesDone).toBe(1250)
    expect(s.bytesTotal).toBe(2500)
    expect(s.speed).toBe(100)
    // the canceled file is not part of the time left: 750 B at 100 B/s
    expect(s.etaMs).toBe(7500)
    expect(s.runPct).toBe(25)
    expect(s.tier).toBe(0)
    expect(s.active).toBe(true)
    expect(s.endedAt).toBeUndefined()
  })

  it("measures the speed itself when the files report none", () => {
    const g = one({
      id: "a",
      type: "file.copy",
      src: "/a/x",
      dst: "/b",
      state: "running",
      total: 10_000,
      done: 1000,
    })
    const rate = createRates()
    expect(summarize(g, T0, rate).speed).toBeUndefined()
    const later = one({
      id: "a",
      type: "file.copy",
      src: "/a/x",
      dst: "/b",
      state: "running",
      total: 10_000,
      done: 3000,
    })
    const s = summarize(later, T0 + 2000, rate)
    expect(s.speed).toBe(1000)
    expect(s.etaMs).toBe(7000)
  })

  it("orders by tier: running, needs the user, waiting, just ended, history", () => {
    const at = (state: Parameters<typeof task>[0]["state"], end?: number) =>
      summarize(
        one({ type: "file.copy", src: "/a/x", dst: "/b", state, end }),
        T0 + 20 * 60_000,
        noRates,
      ).tier
    expect(at("running")).toBe(0)
    expect(at("failed", 0)).toBe(1)
    expect(at("queued")).toBe(2)
    expect(at("succeeded", 20 * 60_000 - RECENT_MS + 1)).toBe(3)
    expect(at("succeeded", 0)).toBe(4)
  })

  it("has no end while a file still waits", () => {
    const g = one(
      {
        id: "a",
        type: "file.upload",
        dst: "/up",
        state: "succeeded",
        end: 100,
      },
      {
        id: "b",
        type: "file.upload",
        dst: "/up",
        at: 10,
        state: "queued",
        notStarted: true,
      },
    )
    const s = summarize(g, T0 + 1000, noRates)
    expect(s.endedAt).toBeUndefined()
    expect(s.tier).toBe(2)
  })

  it("has no start until a member has started, and its creation time then", () => {
    const g = one({
      type: "file.copy",
      src: "/a/x",
      dst: "/b",
      state: "queued",
      notStarted: true,
      at: 500,
    })
    const s = summarize(g, T0 + 1000, noRates)
    expect(s.startedAt).toBeUndefined()
    expect(s.createdAt).toBe(T0 + 500)
  })

  it("points at the file stuck the longest", () => {
    const g = one(
      {
        id: "a",
        type: "file.upload",
        dst: "/up",
        state: "running",
        stale: true,
        updated: 300,
      },
      {
        id: "b",
        type: "file.upload",
        dst: "/up",
        at: 10,
        state: "running",
        stale: true,
        updated: 100,
      },
      {
        id: "c",
        type: "file.upload",
        dst: "/up",
        at: 20,
        state: "running",
        updated: 0,
      },
    )
    const s = summarize(g, T0 + 60_000, noRates)
    expect(s.current?.id).toBe("b")
    expect(s.staleSince).toBe(T0 + 100)
  })

  it("reads a sync job from its stats", () => {
    const [g] = groupTasks([
      syncTask("j", "/115/a", "/s3/b", {
        stats: {
          totalTransfers: 10,
          transfers: 4,
          transferring: [{ name: "x", percentage: 50 }],
          bytes: 400,
          totalBytes: 1000,
          speed: 50,
          eta: 12,
        },
        counters: { errors: 1 },
      } as never),
    ])
    const s = summarize(g, T0 + 1000, noRates)
    expect(s.counts).toEqual({
      done: 4,
      running: 1,
      queued: 4,
      failed: 1,
      canceled: 0,
    })
    expect(s.speed).toBe(50)
    expect(s.etaMs).toBe(12_000)
    expect(s.runPct).toBe(50)
    expect(s.tier).toBe(0)
  })

  // P1-3: just started, checking, packing or unpacking: nothing is being
  // sent, yet the job runs; it is not history and not "done".
  it.each([
    ["just started", {}],
    ["checking", { stats: { totalChecks: 5, checks: 1, transferring: [] } }],
    ["packing", { stage: "packing", stats: { transferring: [] } }],
    [
      "a check-only job",
      {
        spec: { src: "/115/a", dst: "/s3/b", mode: "check" },
        stats: { checks: 3 },
      },
    ],
  ])("a running job with no file being sent is active (%s)", (_, over) => {
    const [g] = groupTasks([
      syncTask("j", "/115/a", "/s3/b", { state: "running", ...over } as never),
    ])
    // long after it began: only "active" keeps it out of the history
    const s = summarize(g, T0 + 60 * 60_000, noRates)
    expect(s.counts.running).toBe(0)
    expect(s.active).toBe(true)
    expect(s.tier).toBe(0)
  })

  it("a finished job with nothing left is history", () => {
    const [g] = groupTasks([
      syncTask("j", "/115/a", "/s3/b", {
        state: "succeeded",
        ended_at: new Date(T0).toISOString(),
      } as never),
    ])
    const s = summarize(g, T0 + 60 * 60_000, noRates)
    expect(s.active).toBe(false)
    expect(s.tier).toBe(4)
  })
})

describe("relPath", () => {
  it("is a file's path inside its group", () => {
    const tree = one(
      { id: "F", type: "file.copy", src: "/a/F", dst: "/b" },
      {
        id: "x",
        type: "file.copy",
        src: "/a/F/s/x.txt",
        dst: "/b/F/s",
        at: 10,
      },
    )
    expect(relPath(tree, tree.files[0])).toBe("s/x.txt")
    const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e"
    const win = one({
      type: "offline.transfer",
      src: `C:\\tmp\\${UUID}\\Show\\e1.mkv`,
      dst: "/x",
    })
    expect(relPath(win, win.files[0])).toBe("Show/e1.mkv")
  })
})
