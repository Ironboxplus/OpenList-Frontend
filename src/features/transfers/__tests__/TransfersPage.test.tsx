// The transfers page over a stand-in store: failures it shows are seen
// (P1-1), a ?task= link reaches a finished sync job in the history once the
// history has loaded (P1-3), and an older backend's tasks (no group fields)
// still come as one row per operation.
import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { JSX } from "solid-js"
import type { SyncSnapshot, UnifiedTask } from "~/platform/contracts/task"
import { mapSyncSnapshot, mapTache, type TacheRaw } from "../adapter"
import { syncTask, task } from "./task-fixture"

const h = vi.hoisted(() => ({
  setParams: [] as Record<string, unknown>[],
  ctl: {} as {
    setTasks: (t: UnifiedTask[]) => void
    setHistory: (t: UnifiedTask[]) => void
    setLoaded: (v: boolean) => void
    setUnseen: (n: number) => void
    finishHistory: () => void
    setQuery: (p: Record<string, string | undefined>) => void
  },
  markFailedSeen: undefined as unknown as ReturnType<typeof vi.fn>,
  openJob: undefined as unknown as ReturnType<typeof vi.fn>,
}))

vi.mock("@solidjs/router", async (orig) => {
  const { createSignal } = await import("solid-js")
  const [params, setParams] = createSignal<Record<string, string | undefined>>(
    {},
  )
  h.ctl.setQuery = (p) => setParams(p)
  return {
    ...(await orig<Record<string, unknown>>()),
    useSearchParams: () => [
      new Proxy({} as Record<string, string | undefined>, {
        get: (_, k) => params()[k as string],
      }),
      (p: Record<string, string | undefined>) => {
        h.setParams.push(p)
        setParams({ ...params(), ...p })
      },
    ],
  }
})

vi.mock("../service", async () => {
  const { createSignal } = await import("solid-js")
  const [tasks, setTasks] = createSignal<UnifiedTask[]>([])
  const [history, setHistory] = createSignal<UnifiedTask[]>([])
  const [loaded, setLoaded] = createSignal(false)
  const [unseen, setUnseen] = createSignal(0)
  let finish = () => {}
  h.markFailedSeen = vi.fn(() => setUnseen(0))
  h.openJob = vi.fn()
  Object.assign(h.ctl, {
    setTasks,
    setHistory,
    setLoaded,
    setUnseen,
    finishHistory: () => finish(),
  })
  return {
    transfers: {
      tasks,
      history,
      loaded,
      failedUnseenCount: unseen,
      markFailedSeen: h.markFailedSeen,
      loadHistory: () => new Promise<void>((r) => (finish = r)),
      watch: () => () => {},
      openJob: h.openJob,
      syncAvailable: () => true,
      syncCapability: () => "yes",
      detail: () => undefined,
      refresh: () => Promise.resolve(),
      stage: vi.fn(),
      act: vi.fn(),
    },
  }
})

vi.mock("~/hooks", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useT: () => (k: string) => k,
  useTitle: () => {},
  useRouter: () => ({ to: vi.fn() }),
}))
vi.mock("~/store", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  me: () => ({ role: 2 }),
}))
vi.mock("../../shell/topbar-slot", () => ({ useTopBarSlots: () => {} }))
vi.mock("../NewSyncDialog", () => ({ NewSyncDialog: () => null }))
vi.mock("../BandwidthPopover", () => ({ BandwidthPopover: () => null }))
vi.mock("../ops/flip", () => ({ createFlip: () => {} }))
vi.mock("../ops/Toolbar", () => ({ Toolbar: () => null }))
vi.mock("../ops/Overview", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  Overview: () => null,
}))
vi.mock("../ops/TaskRow", async () => {
  const { useOps } = await import("../ops/context")
  return {
    TaskRow: (p: { v: { id: string; s: { tier: number } } }): JSX.Element => {
      const ops = useOps()
      return (
        <div data-row={p.v.id} data-tier={p.v.s.tier}>
          <button data-toggle={p.v.id} onClick={() => ops.toggle(p.v.id)} />
          <button
            data-open-detail={p.v.id}
            onClick={() => ops.detail(p.v.id)}
          />
        </div>
      )
    },
  }
})
vi.mock("../ops/DetailSheet", () => ({
  DetailSheet: (p: {
    open: boolean
    v?: { id: string }
    onClose: () => void
  }): JSX.Element => (
    <div data-testid="detail" data-open={String(p.open)} data-v={p.v?.id ?? ""}>
      <button data-testid="detail-close" onClick={() => p.onClose()} />
    </div>
  ),
}))

import TransfersPage from "../TransfersPage"

const rows = (container: HTMLElement, list = "task-list") =>
  [...container.querySelectorAll(`[data-testid="${list}"] [data-row]`)].map(
    (e) => e.getAttribute("data-row"),
  )
const detail = () => document.querySelector('[data-testid="detail"]')!

beforeEach(() => {
  h.setParams.length = 0
  h.ctl.setQuery({})
  h.ctl.setTasks([])
  h.ctl.setHistory([])
  h.ctl.setLoaded(false)
  h.ctl.setUnseen(0)
  h.openJob.mockClear()
})
afterEach(cleanup)

describe("transfers page: failures seen (P1-1)", () => {
  it("marks them seen when it opens, and again when one fails while it shows", async () => {
    h.ctl.setUnseen(2)
    render(() => <TransfersPage />)
    expect(h.markFailedSeen).toHaveBeenCalled()
    const calls = h.markFailedSeen.mock.calls.length
    h.ctl.setUnseen(1)
    await waitFor(() =>
      expect(h.markFailedSeen.mock.calls.length).toBeGreaterThan(calls),
    )
  })
})

describe("transfers page: ?task= (P1-3)", () => {
  const job = syncTask("j1", "/115/a", "/s3/b", {
    state: "succeeded",
    ended_at: "2026-01-01T00:00:00Z",
  })

  it("opens a finished sync job from the history, once the history has loaded", async () => {
    h.ctl.setQuery({ task: "sync:j1" })
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await Promise.resolve()
    // the list is in, the history is not: it waits, the link kept
    expect(detail().getAttribute("data-open")).toBe("false")
    expect(h.setParams).toEqual([])
    h.ctl.setHistory([job])
    h.ctl.finishHistory()
    await waitFor(() => expect(detail().getAttribute("data-open")).toBe("true"))
    expect(detail().getAttribute("data-v")).toBe("sync:j1")
    expect(h.openJob).toHaveBeenCalledWith("j1")
    expect(
      document
        .querySelector('[data-testid="history-toggle"]')!
        .getAttribute("aria-expanded"),
    ).toBe("true")
    expect(h.setParams).toContainEqual({ task: undefined })
  })

  it("opens the row a live task is in, and drops a link to nothing", async () => {
    const t1 = task({
      id: "t1",
      type: "file.copy",
      src: "/a/x",
      dst: "/b",
      state: "running",
    })
    h.ctl.setTasks([t1])
    h.ctl.setQuery({ task: "t1" })
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await waitFor(() => expect(detail().getAttribute("data-open")).toBe("true"))
    expect(detail().getAttribute("data-v")).toBe("one:t1")
    cleanup()
    h.setParams.length = 0
    h.ctl.setQuery({ task: "nope" })
    render(() => <TransfersPage />)
    // in neither list: it waits for the history, then the link goes
    await Promise.resolve()
    expect(h.setParams).toEqual([])
    h.ctl.finishHistory()
    await waitFor(() => expect(h.setParams).toContainEqual({ task: undefined }))
    expect(detail().getAttribute("data-open")).toBe("false")
  })

  it("opens a finished sync job from its bare id, once the history has loaded", async () => {
    h.ctl.setQuery({ task: "j1" })
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await Promise.resolve()
    // the list is in, the history is not: it waits, the link kept
    expect(detail().getAttribute("data-open")).toBe("false")
    expect(h.setParams).toEqual([])
    h.ctl.setHistory([job])
    h.ctl.finishHistory()
    await waitFor(() => expect(detail().getAttribute("data-open")).toBe("true"))
    expect(detail().getAttribute("data-v")).toBe("sync:j1")
    expect(h.setParams).toContainEqual({ task: undefined })
  })
})

describe("transfers page: ?task= with the backend's own task id", () => {
  const NOW = new Date("2026-12-24T10:00:00Z")
  const raw = (id: string, name: string): TacheRaw => ({
    id,
    name,
    creator: "admin",
    creator_role: 2,
    state: 1,
    status: "copying",
    progress: 10,
    start_time: "2026-12-24T09:59:00Z",
    end_time: null,
    total_bytes: 1000,
    error: "",
  })

  it("opens the row of a file's copy task from its bare id (abc123, not copy:abc123)", async () => {
    // a folder copied to another storage: a task for the folder, one for the file
    const folder = mapTache(
      raw("F1", "copy [/a](/F) to [/b](/out)"),
      "copy",
      false,
      NOW,
    )
    const file = mapTache(
      raw("abc123", "copy [/a](/F/x.txt) to [/b](/out/F)"),
      "copy",
      false,
      NOW,
    )
    expect(file.id).toBe("copy:abc123")
    h.ctl.setTasks([folder, file])
    h.ctl.setQuery({ task: "abc123" })
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await waitFor(() => expect(detail().getAttribute("data-open")).toBe("true"))
    expect(detail().getAttribute("data-v")).toBe("tree:copy:F1")
    expect(h.setParams).toContainEqual({ task: undefined })
  })

  it("opens a running sync job's row from its bare id", async () => {
    const snap = {
      id: "j9",
      spec: { src: "/115/a", dst: "/s3/b", mode: "copy" },
      state: "running",
      started_at: "2026-12-24T09:59:00Z",
      counters: {},
    } as unknown as SyncSnapshot
    h.ctl.setTasks([mapSyncSnapshot(snap, NOW)])
    h.ctl.setQuery({ task: "j9" })
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await waitFor(() => expect(detail().getAttribute("data-open")).toBe("true"))
    expect(detail().getAttribute("data-v")).toBe("sync:j9")
  })
})

describe("transfers page: an older backend", () => {
  it("shows its tasks as one row per operation, and the sync history below", async () => {
    // no group_id: a folder copy (its tree) and two uploads seconds apart
    const now = Date.now() - Date.parse("2026-12-24T10:00:00Z")
    const live = [
      task({
        id: "F",
        type: "file.copy",
        src: "/a/F",
        dst: "/b",
        state: "running",
        at: now,
      }),
      task({
        id: "x",
        type: "file.copy",
        src: "/a/F/x",
        dst: "/b/F",
        state: "queued",
        at: now + 100,
      }),
      task({
        id: "u1",
        type: "file.upload",
        src: "1.jpg",
        dst: "/up",
        state: "running",
        at: now,
      }),
      task({
        id: "u2",
        type: "file.upload",
        src: "2.jpg",
        dst: "/up",
        state: "queued",
        at: now + 2000,
      }),
    ]
    h.ctl.setTasks(live)
    h.ctl.setHistory([
      syncTask("old", "/115/a", "/s3/b", {
        state: "succeeded",
        ended_at: "2026-01-01T00:00:00Z",
      }),
    ])
    const { container } = render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await waitFor(() => expect(rows(container).length).toBe(2))
    expect(rows(container).sort()).toEqual(["tree:F", "up:u1"])
    expect(rows(container, "history-list")).toEqual(["sync:old"])
  })
})

describe("P0-1: the sync job whose events are fetched", () => {
  const running = () =>
    syncTask("j1", "/115/a", "/s3/b", {
      state: "running",
      stats: { transferring: [] },
    } as never)
  const other = () =>
    syncTask("j2", "/115/c", "/s3/d", { state: "running" } as never)
  const click = (sel: string) =>
    fireEvent.click(document.querySelector<HTMLElement>(sel)!)
  /** The jobs the page asked the store to follow, in order (closing is undefined). */
  const asked = () => h.openJob.mock.calls.map((c) => c[0])

  it("is asked for once while its row is open, however often the list polls", async () => {
    h.ctl.setTasks([running(), other()])
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await waitFor(() =>
      expect(document.querySelector('[data-toggle="sync:j1"]')).not.toBeNull(),
    )
    // running with no file being sent (P1-3): a live row, not history
    expect(
      document.querySelector('[data-row="sync:j1"]')!.getAttribute("data-tier"),
    ).toBe("0")
    expect(rows(document.body)).toContain("sync:j1")
    h.openJob.mockClear()
    click('[data-toggle="sync:j1"]')
    expect(asked()).toEqual(["j1"])
    // every poll brings new row objects: nothing is asked again
    for (let i = 0; i < 5; i++) h.ctl.setTasks([running(), other()])
    await Promise.resolve()
    expect(asked()).toEqual(["j1"])
    // its drawer opens and closes over the open row: still the same job
    click('[data-open-detail="sync:j1"]')
    h.ctl.setTasks([running(), other()])
    click('[data-testid="detail-close"]')
    expect(asked()).toEqual(["j1"])
    // the row folds: the store lets the job go
    click('[data-toggle="sync:j1"]')
    expect(asked()).toEqual(["j1", undefined])
  })

  it("the drawer's job comes first, then the row opened last; a closed drawer lets go", async () => {
    h.ctl.setTasks([running(), other()])
    render(() => <TransfersPage />)
    h.ctl.setLoaded(true)
    await waitFor(() =>
      expect(document.querySelector('[data-toggle="sync:j2"]')).not.toBeNull(),
    )
    h.openJob.mockClear()
    click('[data-open-detail="sync:j2"]')
    expect(asked()).toEqual(["j2"])
    click('[data-toggle="sync:j1"]')
    expect(asked()).toEqual(["j2"])
    click('[data-testid="detail-close"]')
    expect(asked()).toEqual(["j2", "j1"])
    click('[data-toggle="sync:j1"]')
    expect(asked()).toEqual(["j2", "j1", undefined])
    // a drawer alone, closed: let go
    click('[data-open-detail="sync:j2"]')
    click('[data-testid="detail-close"]')
    expect(asked()).toEqual(["j2", "j1", undefined, "j2", undefined])
  })
})
