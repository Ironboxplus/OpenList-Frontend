// The list's orders: status first by default; the other keys either way, with
// what has not started kept after what has; the files inside a group.
import { describe, expect, it } from "vitest"
import { groupTasks } from "../grouping"
import {
  compareFiles,
  compareViews,
  isSortKey,
  movedCount,
  type View,
} from "../sorting"
import { summarize } from "../summary"
import { T0, task, type TaskOpts } from "./task-fixture"

const NOW = T0 + 60 * 60_000

const view = (o: TaskOpts & { name?: string }): View => {
  const [g] = groupTasks([task({ src: `/a/${o.id}`, dst: "/b", ...o })])
  const named = o.name ? { ...g, name: o.name } : g
  return { id: g.id, g: named, s: summarize(named, NOW, () => undefined) }
}
const order = (
  vs: View[],
  key: Parameters<typeof compareViews>[0],
  desc: boolean,
) =>
  [...vs]
    .sort(compareViews(key, desc))
    .map((v) => v.g.head?.id ?? v.g.members[0].id)

describe("compareViews", () => {
  const running = view({
    id: "run",
    type: "file.copy",
    state: "running",
    at: 1000,
    total: 10,
    done: 5,
  })
  const failed = view({
    id: "fail",
    type: "file.copy",
    state: "failed",
    at: 2000,
    end: 3000,
  })
  const waiting = view({
    id: "wait",
    type: "file.copy",
    state: "queued",
    at: 3000,
    notStarted: true,
  })
  const justDone = view({
    id: "recent",
    type: "file.copy",
    state: "succeeded",
    at: 4000,
    end: NOW - 60_000,
    total: 100,
  })
  const old = view({
    id: "old",
    type: "file.copy",
    state: "succeeded",
    at: 5000,
    end: 6000,
    total: 1000,
  })
  const all = [old, justDone, waiting, failed, running]

  it("puts running, then what needs the user, waiting, just ended, history", () => {
    expect(order(all, "status", false)).toEqual([
      "run",
      "fail",
      "wait",
      "recent",
      "old",
    ])
  })

  it("breaks a tie newest first, then by id, so rows do not swap between polls", () => {
    const a = view({ id: "a", type: "file.copy", state: "running", at: 100 })
    const b = view({ id: "b", type: "file.copy", state: "running", at: 200 })
    const c = view({ id: "c", type: "file.copy", state: "running", at: 200 })
    expect(order([a, c, b], "status", false)).toEqual(["b", "c", "a"])
  })

  it("keeps what has not started after every started one, whichever way it runs", () => {
    expect(order(all, "started", true)).toEqual([
      "old",
      "recent",
      "fail",
      "run",
      "wait",
    ])
    expect(order(all, "started", false)).toEqual([
      "run",
      "fail",
      "recent",
      "old",
      "wait",
    ])
    const w2 = view({
      id: "w2",
      type: "file.copy",
      state: "queued",
      at: 9000,
      notStarted: true,
    })
    // among those, newest created first
    expect(order([waiting, w2, running], "started", false)).toEqual([
      "run",
      "w2",
      "wait",
    ])
  })

  it("orders by size and by name", () => {
    expect(order([justDone, old], "size", true)).toEqual(["old", "recent"])
    const n2 = view({ id: "n2", type: "file.copy", name: "第2集" })
    const n10 = view({ id: "n10", type: "file.copy", name: "第10集" })
    // numbers in names in their natural order
    expect(order([n10, n2], "name", false)).toEqual(["n2", "n10"])
  })

  it("knows its keys", () => {
    expect(isSortKey("progress")).toBe(true)
    expect(isSortKey("speed")).toBe(false)
  })
})

describe("compareFiles", () => {
  it("lists failed, running, waiting, canceled, done; then paths naturally", () => {
    const files = [
      { id: "1", state: "done" as const, path: "e10.mkv" },
      { id: "2", state: "done" as const, path: "e2.mkv" },
      { id: "3", state: "failed" as const, path: "z.mkv" },
      { id: "4", state: "canceled" as const, path: "a.mkv" },
      { id: "5", state: "running" as const, path: "m.mkv" },
      { id: "6", state: "queued" as const, path: "b.mkv" },
    ]
    expect([...files].sort(compareFiles).map((f) => f.id)).toEqual([
      "3",
      "5",
      "6",
      "4",
      "2",
      "1",
    ])
  })
})

describe("movedCount", () => {
  it("counts the rows a new order would move", () => {
    expect(movedCount(["a", "b", "c"], ["a", "b", "c"])).toBe(0)
    expect(movedCount(["a", "b", "c"], ["b", "a", "c"])).toBe(2)
    // a row that left, or a new one, is not a move of the others
    expect(movedCount(["a", "b"], ["a", "x", "b"])).toBe(1)
    expect(movedCount(["a", "gone"], ["a"])).toBe(0)
  })
})
