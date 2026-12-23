// One row per operation: what needs the user comes first as one button, the
// media library line of a finished download, the stuck file, a sync job's
// counts; the drawer's compact rows drop the extra line.
import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MediaScanJob } from "~/platform/contracts/task"
import { groupTasks } from "../grouping"
import { sourceTarget } from "../ops/actions"
import { OpsContext, type Ops } from "../ops/context"
import { SyncPanel } from "../ops/SyncPanel"
import { rowTargets, TaskRow } from "../ops/TaskRow"
import type { View } from "../sorting"
import { summarize } from "../summary"
import { T0, syncTask, task, type TaskOpts } from "./task-fixture"

vi.mock("~/hooks", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useT: () => (k: string) => k,
}))

afterEach(cleanup)

const NOW = T0 + 60_000

const viewOf = (...opts: TaskOpts[]): View => {
  const gs = groupTasks(opts.map(task))
  expect(gs).toHaveLength(1)
  return { id: gs[0].id, g: gs[0], s: summarize(gs[0], NOW, () => undefined) }
}

const makeOps = (over: Partial<Ops> = {}): Ops => ({
  now: () => NOW,
  isOpen: () => false,
  toggle: vi.fn(),
  detail: vi.fn(),
  flashing: () => false,
  retry: vi.fn(),
  cancel: vi.fn(),
  clear: vi.fn(),
  removeGroup: vi.fn(),
  correct: vi.fn(),
  canOpenMedia: () => true,
  openMedia: vi.fn(),
  canStopSync: () => false,
  stopSync: vi.fn(),
  open: vi.fn(),
  openSource: vi.fn(),
  syncSnapshot: () => undefined,
  ...over,
})

const mount = (v: View, ops = makeOps(), compact = false) => {
  const r = render(() => (
    <OpsContext.Provider value={ops}>
      <TaskRow v={v} compact={compact} />
    </OpsContext.Provider>
  ))
  return { ...r, ops }
}

const scan = (over: Partial<MediaScanJob>): MediaScanJob => ({
  id: "s1",
  media_type: "video",
  path: "/115/dl/X",
  state: "done",
  attempt: 1,
  items: [],
  created_at: "2026-12-24T10:00:00Z",
  ...over,
})

describe("a row's first button", () => {
  it("retries the failed files of a folder copy", () => {
    const v = viewOf(
      { id: "F", type: "file.copy", src: "/a/F", dst: "/b" },
      {
        id: "x",
        type: "file.copy",
        src: "/a/F/x",
        dst: "/b/F",
        at: 10,
        state: "failed",
        end: 20,
      },
      {
        id: "y",
        type: "file.copy",
        src: "/a/F/y",
        dst: "/b/F",
        at: 10,
        end: 20,
      },
    )
    const { getAllByTestId, ops } = mount(v)
    const primary = getAllByTestId("row-primary")[0]
    expect(primary.getAttribute("data-action")).toBe("retry-failed")
    fireEvent.click(primary)
    expect(ops.retry).toHaveBeenCalledWith(v, [
      expect.objectContaining({ id: "x" }),
    ])
  })

  it("restarts a stuck file", () => {
    const v = viewOf({
      id: "s",
      type: "file.copy",
      src: "/a/s",
      dst: "/b",
      state: "running",
      stale: true,
      percent: 40,
    })
    const { getAllByTestId, ops } = mount(v)
    const primary = getAllByTestId("row-primary")[0]
    expect(primary.getAttribute("data-action")).toBe("retry-stalled")
    fireEvent.click(primary)
    expect(ops.retry).toHaveBeenCalledWith(
      v,
      [expect.objectContaining({ id: "s" })],
      "stalled",
    )
  })

  it("offers a correction when the library is not sure of a work", () => {
    const v = viewOf({
      id: "dl",
      type: "offline.download",
      src: "magnet:?dn=X",
      dst: "/115/dl",
      end: 0,
      mediaScan: scan({
        items: [
          {
            id: 7,
            path: "/115/dl/X",
            title: "X",
            is_folder: true,
            recognized: false,
          },
        ],
      }),
    })
    const { getAllByTestId, getByTestId, ops } = mount(v)
    const primary = getAllByTestId("row-primary")[0]
    expect(primary.getAttribute("data-action")).toBe("correct")
    expect(getByTestId("task-media").getAttribute("data-state")).toBe(
      "unrecognized",
    )
    fireEvent.click(primary)
    expect(ops.correct).toHaveBeenCalledWith(v)
  })

  it("offers no correction it cannot make (the work is out of the user's reach, P2-7)", () => {
    const v = viewOf({
      id: "dl",
      type: "offline.download",
      src: "magnet:?dn=X",
      dst: "/115/dl",
      end: 0,
      mediaScan: scan({
        items: [
          {
            id: 7,
            path: "/115/dl/X",
            title: "X",
            is_folder: true,
            recognized: false,
          },
        ],
      }),
    })
    const { queryAllByTestId, getByTestId } = mount(
      v,
      makeOps({ canOpenMedia: () => false }),
    )
    expect(getByTestId("task-media").getAttribute("data-state")).toBe(
      "unrecognized",
    )
    expect(queryAllByTestId("row-primary")).toHaveLength(0)
  })

  it("is not there when nothing waits for the user", () => {
    const v = viewOf({
      type: "file.copy",
      src: "/a/z",
      dst: "/b",
      state: "running",
    })
    expect(mount(v).queryAllByTestId("row-primary")).toHaveLength(0)
  })
})

describe("a download's media library line", () => {
  it("says the files are being added", () => {
    const v = viewOf({
      type: "offline.download",
      src: "magnet:?dn=X",
      dst: "/115/dl",
      end: 0,
      mediaScan: scan({ state: "running" }),
    })
    const { getByTestId, queryByTestId } = mount(v)
    expect(getByTestId("task-media").getAttribute("data-state")).toBe("adding")
    expect(queryByTestId("task-media-open")).toBeNull()
  })

  it("opens what was added", () => {
    const v = viewOf({
      type: "offline.download",
      src: "magnet:?dn=X",
      dst: "/115/dl",
      end: 0,
      mediaScan: scan({
        items: [
          {
            id: 7,
            path: "/115/dl/X",
            title: "X",
            is_folder: true,
            recognized: true,
          },
        ],
      }),
    })
    const { getByTestId, ops } = mount(v)
    expect(getByTestId("task-media").getAttribute("data-state")).toBe("added")
    fireEvent.click(getByTestId("task-media-open"))
    expect(ops.openMedia).toHaveBeenCalledWith(v)
  })

  it("is left out of the drawer's compact rows", () => {
    const v = viewOf({
      type: "offline.download",
      src: "magnet:?dn=X",
      dst: "/115/dl",
      end: 0,
      mediaScan: scan({ state: "running" }),
    })
    expect(mount(v, makeOps(), true).queryByTestId("task-media")).toBeNull()
  })
})

describe("a sync job's row", () => {
  it("counts the rapid, real and unchanged files and the errors", () => {
    const [g] = groupTasks([
      syncTask("j", "/115/a", "/s3/b", {
        counters: { uploaded: 5, rapid_uploads: 2, match: 9, errors: 1 },
      } as never),
    ])
    const v = { id: g.id, g, s: summarize(g, NOW, () => undefined) }
    const { container } = mount(v)
    const text = container.textContent ?? ""
    expect(text).toContain("transfers.ops.sync.rapid 2")
    expect(text).toContain("transfers.ops.sync.real 3")
    expect(text).toContain("transfers.ops.sync.match 9")
    expect(text).toContain("transfers.ops.sync.errors_unit")
  })
})

describe("a sync job packing small files", () => {
  const packing = () => {
    const [g] = groupTasks([
      syncTask("p", "/115/a", "/s3/b", {
        stage: "packing",
        pack_stats: {
          packed_files: 61,
          packs_written: 2,
          bytes_in: 1000,
          bytes_out: 400,
        },
      } as never),
    ])
    return { id: g.id, g, s: summarize(g, NOW, () => undefined) }
  }

  it("says so on its row while it runs", () => {
    const { getByTestId } = mount(packing())
    expect(getByTestId("sync-stage").textContent).toBe("transfers.card.packing")
  })

  it("shows the stage and the counters in its panel", () => {
    const v = packing()
    const { getByTestId } = render(() => (
      <OpsContext.Provider value={makeOps()}>
        <SyncPanel v={v} />
      </OpsContext.Provider>
    ))
    const pack = getByTestId("sync-pack")
    expect(pack.querySelector("[data-testid=pack-stage]")?.textContent).toBe(
      "transfers.detail.stage_packing",
    )
    expect(
      pack.querySelector("[data-testid=pack-packed_files]")?.textContent,
    ).toBe("61")
    expect(pack.querySelector("[data-testid=pack-ratio]")).not.toBeNull()
  })
})

describe("rowTargets", () => {
  it("cancels what runs or waits, and removes only an operation that has ended", () => {
    const running = viewOf(
      { id: "a", type: "file.upload", dst: "/up", state: "running" },
      {
        id: "b",
        type: "file.upload",
        dst: "/up",
        at: 10,
        state: "queued",
        notStarted: true,
      },
      { id: "c", type: "file.upload", dst: "/up", at: 20, end: 30 },
    )
    const r = rowTargets(running)
    expect(r.cancel.map((t) => t.id).sort()).toEqual(["a", "b"])
    expect(r.removable).toBe(false)
    // a server-side upload cannot be retried (its file came with the request)
    const failedUpload = viewOf({
      type: "file.upload",
      dst: "/up",
      state: "failed",
      end: 0,
    })
    expect(rowTargets(failedUpload).failed).toEqual([])
    expect(rowTargets(failedUpload).removable).toBe(true)
  })
})

describe("where a row's source opens (P2-8)", () => {
  it("a single file's copy or move: its folder, with the file lit", () => {
    const copy = viewOf({
      type: "file.copy",
      src: "/115/a/movie.mkv",
      dst: "/s3/b",
    })
    expect(copy.g.via).toBe("single")
    expect(sourceTarget(copy)).toEqual({
      dir: "/115/a",
      highlight: "movie.mkv",
    })
    const move = viewOf({ type: "file.move", src: "/x.txt", dst: "/b" })
    expect(sourceTarget(move)).toEqual({ dir: "/", highlight: "x.txt" })
  })

  it("an archive being extracted: its folder, with the archive lit", () => {
    const zip = viewOf({
      type: "archive.extract",
      src: "/115/dl/pack.zip",
      dst: "/115/out",
    })
    expect(zip.g.kind).toBe("decompress")
    expect(sourceTarget(zip)).toEqual({
      dir: "/115/dl",
      highlight: "pack.zip",
    })
  })

  it("a folder copied as a tree: the folder itself", () => {
    const tree = viewOf(
      { id: "F", type: "file.copy", src: "/a/F", dst: "/b" },
      { id: "x", type: "file.copy", src: "/a/F/x", dst: "/b/F", at: 10 },
    )
    expect(tree.g.via).not.toBe("single")
    expect(sourceTarget(tree)).toEqual({ dir: "/a/F" })
  })
})
