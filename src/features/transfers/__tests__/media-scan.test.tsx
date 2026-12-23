import { render, screen } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { MediaScanJob, UnifiedTask } from "~/platform/contracts/task"
import { mapTache, type TacheRaw } from "../adapter"
import { groupTasks } from "../grouping"
import { OpsContext, type Ops } from "../ops/context"
import { TaskRow } from "../ops/TaskRow"
import { createTransfersStore, MEDIA_MS, SLOW_MS } from "../store"
import type { StoreDeps } from "../store"
import { summarize } from "../summary"

vi.mock("~/hooks", async () => {
  const i18n = await import("@solid-primitives/i18n")
  const { dict } = await import("~/lang/en/entry")
  const flat = i18n.flatten(dict) as Record<string, string>
  return {
    useT: () => (key: string, params?: Record<string, string | number>) => {
      const tpl = flat[key]
      if (typeof tpl !== "string") return key
      return params ? i18n.resolveTemplate(tpl, params) : tpl
    },
  }
})

const NOW = new Date("2026-12-02T10:00:00Z")

const job = (over: Partial<MediaScanJob> = {}): MediaScanJob => ({
  id: "j1",
  media_type: "video",
  path: "/lib/新片 (2026)",
  state: "running",
  attempt: 1,
  items: [],
  created_at: "2026-12-02T09:59:50Z",
  ...over,
})

const download = (over: Partial<TacheRaw> = {}): TacheRaw => ({
  id: "d1",
  name: "download http://example.com/a.mkv to (/lib/新片 (2026))",
  creator: "admin",
  creator_role: 2,
  state: 2,
  status: "",
  progress: 100,
  start_time: "2026-12-02T09:59:00Z",
  end_time: "2026-12-02T09:59:50Z",
  total_bytes: 1000,
  error: "",
  ...over,
})

const card = (j: MediaScanJob): UnifiedTask =>
  mapTache(download({ media_scan: j }), "offline_download", true, NOW)

/** The transfers page's row of the download (its operation). */
const Row = (props: { task: UnifiedTask }) => {
  const [g] = groupTasks([props.task])
  const v = { id: g.id, g, s: summarize(g, NOW.getTime(), () => undefined) }
  const ops = new Proxy({} as Ops, {
    get: (_, k) =>
      k === "now"
        ? () => NOW.getTime()
        : k === "canOpenMedia"
          ? () => true
          : k === "isOpen" || k === "flashing" || k === "canStopSync"
            ? () => false
            : () => undefined,
  })
  return (
    <OpsContext.Provider value={ops}>
      <TaskRow v={v} />
    </OpsContext.Provider>
  )
}

describe("a download's media scan in the task list", () => {
  it("is carried from the task list to the task", () => {
    expect(card(job()).mediaScan?.id).toBe("j1")
    expect(
      mapTache(download(), "offline_download", true, NOW).mediaScan,
    ).toBeUndefined()
  })

  it("the row says the files are being added, then what was added", () => {
    const { unmount } = render(() => <Row task={card(job())} />)
    const line = screen.getByTestId("task-media")
    expect(line.getAttribute("data-state")).toBe("adding")
    expect(line.textContent).toContain("Adding to the media library")
    unmount()

    const added = job({
      state: "done",
      ended_at: "2026-12-02T10:00:00Z",
      items: [
        {
          id: 7,
          path: "/lib/新片 (2026)",
          title: "新片",
          is_folder: true,
          recognized: true,
        },
      ],
    })
    render(() => <Row task={card(added)} />)
    expect(screen.getByTestId("task-media").textContent).toContain(
      "Added: 新片",
    )
    expect(screen.getByTestId("task-media-open")).toBeTruthy()
  })

  it("a work the rules are not sure of is offered for correction", () => {
    const unsure = job({
      state: "done",
      items: [
        {
          id: 8,
          path: "/lib/xyz",
          title: "xyz",
          is_folder: true,
          recognized: false,
        },
      ],
    })
    render(() => <Row task={card(unsure)} />)
    expect(screen.getByTestId("task-media").getAttribute("data-state")).toBe(
      "unrecognized",
    )
    // the row's first button is the correction
    expect(
      screen.getAllByTestId("row-primary")[0].getAttribute("data-action"),
    ).toBe("correct")
  })
})

const ok = <T,>(data: T) => Promise.resolve({ code: 200, message: "ok", data })

describe("the store tells a download's media scan", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const run = (lists: { undone: TacheRaw[]; done: TacheRaw[] }) => {
    const onMediaScan = vi.fn()
    const fetchTache = vi.fn((type: string, done: boolean) =>
      ok(type === "offline_download" ? (done ? lists.done : lists.undone) : []),
    )
    const deps: StoreDeps = {
      fetchTache: fetchTache as any,
      postTache: vi.fn(() => ok(null)) as any,
      fetchSyncList: vi.fn(() => ok([])) as any,
      fetchSyncHistory: vi.fn(() => ok([])) as any,
      fetchSyncJob: vi.fn(() => ok(null)) as any,
      cancelSync: vi.fn(() => ok(null)) as any,
      isAdmin: () => false,
      isHidden: () => false,
      notifyError: vi.fn(),
      info: vi.fn(),
      now: () => NOW,
      storage: { getItem: () => null, setItem: () => {} },
      onMediaScan,
    }
    const doneCalls = () =>
      fetchTache.mock.calls.filter(
        ([type, done]) => type === "offline_download" && done,
      ).length
    return { deps, onMediaScan, doneCalls }
  }
  const settle = () => vi.advanceTimersByTimeAsync(0)

  it("once when it starts and once when it ends, reading the done list meanwhile", async () => {
    const lists = {
      undone: [download({ state: 1, end_time: null })],
      done: [] as TacheRaw[],
    }
    const h = run(lists)
    const s = createTransfersStore(h.deps)
    s.start()
    await settle()
    expect(h.onMediaScan).not.toHaveBeenCalled()

    // the download is over; its files are being added
    lists.undone = []
    lists.done = [download({ media_scan: job() })]
    await vi.advanceTimersByTimeAsync(SLOW_MS)
    expect(h.onMediaScan).toHaveBeenCalledTimes(1)
    expect(h.onMediaScan.mock.calls[0][1]).toBe("started")

    // while it runs the done list is read every MEDIA_MS
    const before = h.doneCalls()
    await vi.advanceTimersByTimeAsync(MEDIA_MS)
    expect(h.doneCalls()).toBe(before + 1)
    expect(h.onMediaScan).toHaveBeenCalledTimes(1)

    lists.done = [
      download({
        media_scan: job({
          state: "done",
          ended_at: "2026-12-02T10:00:00Z",
          items: [
            {
              id: 7,
              path: "/lib/新片 (2026)",
              title: "新片",
              is_folder: true,
              recognized: true,
            },
          ],
        }),
      }),
    ]
    await vi.advanceTimersByTimeAsync(MEDIA_MS)
    expect(h.onMediaScan).toHaveBeenCalledTimes(2)
    expect(h.onMediaScan.mock.calls[1][1]).toBe("ended")

    // nothing more, however often it is polled
    await vi.advanceTimersByTimeAsync(SLOW_MS * 5)
    expect(h.onMediaScan).toHaveBeenCalledTimes(2)
    s.stop()
    s.dispose()
  })

  it("not at all for a scan that was already over when the page opened", async () => {
    const h = run({
      undone: [],
      done: [
        download({
          media_scan: job({ state: "done", ended_at: "2026-12-02T09:59:55Z" }),
        }),
      ],
    })
    const s = createTransfersStore(h.deps)
    s.start()
    await settle()
    await vi.advanceTimersByTimeAsync(SLOW_MS * 5)
    expect(h.onMediaScan).not.toHaveBeenCalled()
    s.stop()
    s.dispose()
  })
})
