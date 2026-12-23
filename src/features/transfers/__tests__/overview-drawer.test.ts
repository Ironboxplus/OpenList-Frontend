// The page's five numbers (totalsOf) and what the task center drawer keeps
// (drawerViews), both read from the same grouped views as the list.
import { describe, expect, it, vi } from "vitest"

vi.mock("../service", () => ({ transfers: {} }))

import { DRAWER_LIMIT, DRAWER_RECENT_MS } from "../adapter"
import { groupTasks } from "../grouping"
import { totalsOf } from "../ops/Overview"
import type { View } from "../sorting"
import { summarize } from "../summary"
import { drawerViews } from "../TaskCenter"
import { T0, task, type TaskOpts } from "./task-fixture"

const NOW = T0 + 60 * 60_000

const viewOf = (...opts: TaskOpts[]): View => {
  const gs = groupTasks(opts.map(task))
  expect(gs).toHaveLength(1)
  return { id: gs[0].id, g: gs[0], s: summarize(gs[0], NOW, () => undefined) }
}

describe("totalsOf", () => {
  it("adds up the running, failed, waiting and stalled operations", () => {
    const busy = viewOf(
      {
        id: "a",
        type: "file.upload",
        dst: "/up",
        state: "running",
        total: 1000,
        done: 0,
        speed: 100,
        at: NOW - T0,
      },
      {
        id: "b",
        type: "file.upload",
        dst: "/up",
        state: "failed",
        at: NOW - T0 + 10,
        end: NOW - T0 + 20,
      },
      {
        id: "c",
        type: "file.upload",
        dst: "/up",
        state: "queued",
        at: NOW - T0 + 20,
        notStarted: true,
      },
    )
    const stuck = viewOf({
      id: "s",
      type: "file.copy",
      src: "/a/s",
      dst: "/b",
      state: "running",
      total: 10_000,
      done: 0,
      speed: 1,
      stale: true,
      updated: 0,
    })
    const idle = viewOf({
      id: "d",
      type: "file.copy",
      src: "/a/d",
      dst: "/b",
      end: 0,
    })
    const t = totalsOf([busy, stuck, idle])
    expect(t.activeTasks).toBe(2)
    expect(t.runningFiles).toBe(2)
    expect(t.speedKnown).toBe(true)
    expect(t.speed).toBe(101)
    // the stuck one's time left is not believed: 1000 B at 100 B/s
    expect(t.etaMs).toBe(10_000)
    expect(t.failedFiles).toBe(1)
    expect(t.failedTasks).toBe(1)
    expect(t.queuedFiles).toBe(1)
    expect(t.queuedTasks).toBe(1)
    expect(t.stalledTasks).toBe(1)
  })

  it("knows no speed while nothing reports one", () => {
    const t = totalsOf([
      viewOf({ type: "file.copy", src: "/a/x", dst: "/b", end: 0 }),
    ])
    expect(t.speedKnown).toBe(false)
    expect(t.etaMs).toBeUndefined()
  })
})

describe("drawerViews", () => {
  it("keeps what runs or waits and what ended in the last ten minutes, in status order", () => {
    const run = viewOf({
      id: "run",
      type: "file.copy",
      src: "/a/run",
      dst: "/b",
      state: "running",
    })
    const wait = viewOf({
      id: "wait",
      type: "file.copy",
      src: "/a/wait",
      dst: "/b",
      state: "queued",
      notStarted: true,
    })
    const recent = viewOf({
      id: "recent",
      type: "file.copy",
      src: "/a/r",
      dst: "/b",
      end: NOW - T0 - DRAWER_RECENT_MS + 1000,
    })
    const old = viewOf({
      id: "old",
      type: "file.copy",
      src: "/a/o",
      dst: "/b",
      end: 0,
    })
    const kept = drawerViews([old, recent, wait, run], NOW)
    expect(kept.map((v) => v.g.members[0].id)).toEqual([
      "run",
      "wait",
      "recent",
    ])
  })

  it("keeps at most DRAWER_LIMIT", () => {
    const many = Array.from({ length: DRAWER_LIMIT + 3 }, (_, i) =>
      viewOf({
        id: `r${i}`,
        type: "file.copy",
        src: `/a/r${i}`,
        dst: "/b",
        state: "running",
        at: i,
      }),
    )
    expect(drawerViews(many, NOW)).toHaveLength(DRAWER_LIMIT)
  })
})
