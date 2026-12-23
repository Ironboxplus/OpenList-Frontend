// P1-4: the card asks the transfers store for its fast cadence once while
// something runs in this folder. It re-asked at every poll (each brings new
// task objects, and watch() read the store's own signals), restarting the
// store's timer each time.
import { cleanup, render } from "@solidjs/testing-library"
import { createSignal } from "solid-js"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { UnifiedTask } from "~/platform/contracts/task"

const h = vi.hoisted(() => ({
  tasks: undefined as unknown as () => UnifiedTask[],
  watch: vi.fn(),
  release: vi.fn(),
}))

vi.mock("~/hooks", () => ({
  useT: () => (k: string) => k,
  useRouter: () => ({ pathname: () => "/a", to: vi.fn() }),
}))
vi.mock("~/store", () => ({
  objStore: { state: 3 },
  State: { Folder: 3 },
}))
vi.mock("../../transfers/service", () => ({
  transfers: {
    tasks: () => h.tasks(),
    watch: () => {
      h.watch()
      return h.release
    },
  },
}))

import { DirTasksCard } from "../DirTasksCard"

const task = (id: string, percent: number, state = "running") =>
  ({
    id,
    type: "file.copy",
    state,
    title: id,
    progress: { percent, updatedAt: "2026-12-23T10:00:00Z" },
    createdAt: "2026-12-23T10:00:00Z",
    source: { path: "/b/x" },
    destination: { path: "/a" },
    legacy: { kind: "tache", tacheType: "copy", done: false, name: id },
  }) as unknown as UnifiedTask

afterEach(() => {
  cleanup()
  h.watch.mockReset()
  h.release.mockReset()
})

describe("DirTasksCard and the fast cadence (P1-4)", () => {
  it("asks once while tasks run here, however often they report", () => {
    const [tasks, setTasks] = createSignal([task("copy:1", 10)])
    h.tasks = tasks
    render(() => <DirTasksCard />)
    expect(h.watch).toHaveBeenCalledTimes(1)
    for (const p of [20, 30, 40]) setTasks([task("copy:1", p)])
    setTasks([task("copy:1", 50), task("copy:2", 0)])
    expect(h.watch).toHaveBeenCalledTimes(1)
    expect(h.release).not.toHaveBeenCalled()
  })

  it("lets go when nothing runs here any more, and asks again for new work", () => {
    const [tasks, setTasks] = createSignal([task("copy:1", 10)])
    h.tasks = tasks
    render(() => <DirTasksCard />)
    setTasks([task("copy:1", 100, "failed")])
    expect(h.release).toHaveBeenCalledTimes(1)
    setTasks([task("copy:3", 0)])
    expect(h.watch).toHaveBeenCalledTimes(2)
  })
})
