// One entry per user operation: the backend's group, else rebuilt from what an
// older backend sends (the seven fallbacks of grouping.ts), else one task.
import { describe, expect, it } from "vitest"
import type { UnifiedTask } from "~/platform/contracts/task"
import {
  commonFolder,
  groupTasks,
  landing,
  nameFromUrl,
  UUID_DIR,
  type Group,
} from "../grouping"
import { syncTask, task } from "./task-fixture"

const UUID = "0f8fad5b-d9cb-469f-a165-70867728950e"
const UUID2 = "7c9e6679-7425-40de-944b-e07fc1f90ae7"

const only = (tasks: UnifiedTask[]): Group => {
  const gs = groupTasks(tasks)
  expect(gs).toHaveLength(1)
  return gs[0]
}
const ids = (ts: readonly UnifiedTask[]) => ts.map((t) => t.id).sort()

describe("old backend: a folder copied (tree)", () => {
  // OP copy_move.go: the folder's task runs first and makes one task per
  // entry, below the folder's destination + its name
  const folder = task({ id: "F", type: "file.copy", src: "/a/F", dst: "/b" })
  const x = task({
    id: "x",
    type: "file.copy",
    src: "/a/F/x.txt",
    dst: "/b/F",
    at: 200,
  })
  const sub = task({
    id: "sub",
    type: "file.copy",
    src: "/a/F/sub",
    dst: "/b/F",
    at: 300,
  })
  const y = task({
    id: "y",
    type: "file.copy",
    src: "/a/F/sub/y.txt",
    dst: "/b/F/sub",
    at: 400,
  })

  it("is one entry headed by the folder, the sub-folders not counted as files", () => {
    const g = only([y, x, folder, sub])
    expect(g.via).toBe("tree")
    expect(g.kind).toBe("copy")
    expect(g.id).toBe("tree:F")
    expect(g.head?.id).toBe("F")
    expect(g.name).toBe("F")
    expect(g.source.path).toBe("/a/F")
    expect(g.target.path).toBe("/b/F")
    expect(ids(g.files)).toEqual(["x", "y"])
    // folder tasks (the head too) are not files; a folder copy says so
    expect(ids(g.folders)).toEqual(["F", "sub"])
    expect(g.members).toHaveLength(4)
  })

  it("does not take a task that ran well before the folder as its child", () => {
    const early = task({
      id: "e",
      type: "file.copy",
      src: "/a/F/e.txt",
      dst: "/b/F",
      at: -5000,
    })
    const gs = groupTasks([folder, x, early])
    expect(
      gs
        .find((g) => g.id === "tree:F")
        ?.members.map((t) => t.id)
        .sort(),
    ).toEqual(["F", "x"])
    expect(gs.find((g) => g.id === "one:e")).toBeDefined()
  })

  it("does not take a task that went elsewhere as its child", () => {
    const other = task({
      id: "o",
      type: "file.copy",
      src: "/a/F/o.txt",
      dst: "/c",
      at: 100,
    })
    const gs = groupTasks([folder, other])
    expect(gs.map((g) => g.id).sort()).toEqual(["one:F", "one:o"])
  })

  it("keeps a move apart from a copy of the same folder", () => {
    const mv = task({
      id: "m",
      type: "file.move",
      src: "/a/F/x.txt",
      dst: "/b/F",
      at: 200,
    })
    const gs = groupTasks([folder, mv])
    expect(gs.map((g) => g.id).sort()).toEqual(["one:F", "one:m"])
  })

  it("groups a folder moved the same way", () => {
    const f = task({ id: "MF", type: "file.move", src: "/a/M", dst: "/b" })
    const c = task({
      id: "mc",
      type: "file.move",
      src: "/a/M/c.txt",
      dst: "/b/M",
      at: 100,
    })
    const g = only([f, c])
    expect(g.kind).toBe("move")
    expect(g.via).toBe("tree")
    expect(g.target.path).toBe("/b/M")
  })
})

describe("old backend: an offline download (temp folder)", () => {
  const dl = task({
    id: "dl",
    type: "offline.download",
    src: "magnet:?xt=urn:btih:abc&dn=My+Show",
    dst: "/115/dl",
    end: 5000,
  })
  const e1 = task({
    id: "e1",
    type: "offline.transfer",
    src: `/tmp/${UUID}/My Show/e1.mkv`,
    dst: "/115/dl/My Show",
    at: 6000,
  })
  const e2 = task({
    id: "e2",
    type: "offline.transfer",
    src: `/tmp/${UUID}/My Show/e2.mkv`,
    dst: "/115/dl/My Show",
    at: 6100,
  })

  it("is the download with the transfers out of its temp folder", () => {
    const g = only([e1, dl, e2])
    expect(g.via).toBe("temp-dir")
    expect(g.kind).toBe("offline")
    expect(g.id).toBe("dl:dl")
    expect(g.head?.id).toBe("dl")
    expect(g.name).toBe("My Show")
    expect(g.target.path).toBe("/115/dl")
    expect(ids(g.files)).toEqual(["e1", "e2"])
  })

  it("reads a Windows server's temp folder, written with \\", () => {
    const w = task({
      id: "w",
      type: "offline.transfer",
      src: `C:\\tmp\\${UUID2}\\Show\\e1.mkv`,
      dst: "/115/x",
      at: 0,
    })
    const w2 = task({
      id: "w2",
      type: "offline.transfer",
      src: `C:\\tmp\\${UUID2}\\Show\\e2.mkv`,
      dst: "/115/x",
      at: 10,
    })
    expect(UUID_DIR.test(w.source!.path)).toBe(true)
    const g = only([w, w2])
    expect(g.via).toBe("temp-dir")
    expect(g.id).toBe(`temp:C:\\tmp\\${UUID2}`)
    expect(g.name).toBe("Show")
    expect(g.target.path).toBe("/115/x")
  })

  it("does not give the transfers to a download that ended after they began", () => {
    const late = task({
      id: "late",
      type: "offline.download",
      src: "https://h/x.zip",
      dst: "/115/dl",
      end: 20_000,
    })
    const gs = groupTasks([late, e1])
    expect(gs.map((g) => g.id).sort()).toEqual(["dl:late", `temp:/tmp/${UUID}`])
    expect(gs.find((g) => g.id === "dl:late")?.via).toBe("single")
  })

  it("names a lone download by its link", () => {
    expect(nameFromUrl("magnet:?xt=urn:btih:abc&dn=A%20B")).toBe("A B")
    expect(nameFromUrl("https://h/p/file%201.iso?x=1")).toBe("file 1.iso")
    expect(nameFromUrl(undefined)).toBeUndefined()
  })
})

describe("old backend: an archive extracted", () => {
  const ex = task({
    id: "ex",
    type: "archive.extract",
    src: "/a/x.zip",
    dst: "/b/x",
  })
  const u1 = task({
    id: "u1",
    type: "archive.upload",
    src: "a.txt",
    dst: "/b/x",
    at: 500,
  })
  const u2 = task({
    id: "u2",
    type: "archive.upload",
    src: "d/b.txt",
    dst: "/b/x/d",
    at: 600,
  })

  it("is the extract with its uploads, landing in their folder", () => {
    const g = only([u2, ex, u1])
    expect(g.via).toBe("extract")
    expect(g.kind).toBe("decompress")
    expect(g.id).toBe("zip:ex")
    expect(g.head?.id).toBe("ex")
    expect(g.name).toBe("x.zip")
    expect(g.target.path).toBe("/b/x")
    expect(ids(g.files)).toEqual(["u1", "u2"])
  })

  it("is the extract alone before its uploads appear", () => {
    const g = only([ex])
    expect(g.via).toBe("single")
    expect(g.target.path).toBe("/b/x")
    expect(ids(g.files)).toEqual(["ex"])
  })
})

describe("old backend: uploads through the server (time)", () => {
  it("puts uploads into one folder within 10 s of each other together", () => {
    const a = task({
      id: "a",
      type: "file.upload",
      src: "a.jpg",
      dst: "/up",
      at: 0,
    })
    const b = task({
      id: "b",
      type: "file.upload",
      src: "b.jpg",
      dst: "/up",
      at: 3000,
    })
    const c = task({
      id: "c",
      type: "file.upload",
      src: "c.jpg",
      dst: "/up",
      at: 9000,
    })
    const later = task({
      id: "d",
      type: "file.upload",
      src: "d.jpg",
      dst: "/up",
      at: 25_000,
    })
    const elsewhere = task({
      id: "e",
      type: "file.upload",
      src: "e.jpg",
      dst: "/other",
      at: 1000,
    })
    const gs = groupTasks([later, c, a, elsewhere, b])
    const run = gs.find((g) => g.via === "time")!
    expect(run.id).toBe("up:a")
    expect(run.name).toBe("up")
    expect(run.source).toEqual({ path: "", local: true })
    expect(run.target.path).toBe("/up")
    expect(ids(run.files)).toEqual(["a", "b", "c"])
    expect(gs.map((g) => g.id).sort()).toEqual(["one:d", "one:e", "up:a"])
  })
})

describe("sync jobs and the rest", () => {
  it("makes a sync job one entry", () => {
    const g = only([syncTask("j1", "/115/src", "/s3/dst")])
    expect(g.via).toBe("sync")
    expect(g.kind).toBe("sync")
    expect(g.id).toBe("sync:j1")
    expect(g.name).toBe("src")
    expect(g.target.path).toBe("/s3/dst")
    expect(g.sync?.id).toBe("j1")
  })

  it("makes a task of an unknown type one entry", () => {
    const g = only([
      task({ id: "q", type: "other.thing", src: "/a/q", name: "q" }),
    ])
    expect(g.via).toBe("single")
    expect(g.kind).toBe("other")
    expect(g.name).toBe("q")
  })
})

describe("the backend's group (group_id)", () => {
  const grp = (root?: string, name = "batch") => ({ id: "G", name, root })

  it("takes a folder copy as the backend grouped it, landing where its children went (renamed, DstName)", () => {
    // the folder was copied as "G" (DstName), not under its own name "F"
    const folder = task({
      id: "F",
      type: "file.copy",
      src: "/a/F",
      dst: "/b",
      group: grp("/a/F"),
    })
    const x = task({
      id: "x",
      type: "file.copy",
      src: "/a/F/x.txt",
      dst: "/b/G",
      at: 100,
      group: grp("/a/F"),
    })
    const y = task({
      id: "y",
      type: "file.copy",
      src: "/a/F/s/y.txt",
      dst: "/b/G/s",
      at: 200,
      group: grp("/a/F"),
    })
    const s = task({
      id: "s",
      type: "file.copy",
      src: "/a/F/s",
      dst: "/b/G",
      at: 150,
      group: grp("/a/F"),
    })
    const g = only([folder, x, y, s])
    expect(g.via).toBe("group_id")
    expect(g.id).toBe("g:G")
    expect(g.head?.id).toBe("F")
    expect(g.source.path).toBe("/a/F")
    expect(g.target.path).toBe("/b/G")
    expect(landing(folder)).toBe("/b/F")
    expect(ids(g.files)).toEqual(["x", "y"])
  })

  it("works the landing place out from the folder when its children say nothing", () => {
    const folder = task({
      id: "F",
      type: "file.copy",
      src: "/a/F",
      dst: "/b",
      group: grp("/a/F"),
    })
    const lost = task({
      id: "l",
      type: "file.copy",
      src: "/a/F/l",
      at: 100,
      group: grp("/a/F"),
    })
    const g = only([folder, lost])
    expect(g.target.path).toBe("/b/F")
  })

  it("has no head for a flat selection of files", () => {
    const a = task({
      id: "a",
      type: "file.copy",
      src: "/a/1.txt",
      dst: "/b",
      group: grp(),
    })
    const b = task({
      id: "b",
      type: "file.copy",
      src: "/a/2.txt",
      dst: "/b",
      at: 10,
      group: grp(),
    })
    const g = only([a, b])
    expect(g.head).toBeUndefined()
    expect(g.source.path).toBe("/a")
    expect(g.target.path).toBe("/b")
    expect(ids(g.files)).toEqual(["a", "b"])
  })

  it("makes a single file its own file", () => {
    const a = task({
      id: "a",
      type: "file.copy",
      src: "/a/1.txt",
      dst: "/b",
      group: grp("/a/1.txt"),
    })
    const g = only([a])
    expect(g.head?.id).toBe("a")
    expect(ids(g.files)).toEqual(["a"])
    expect(g.target.path).toBe("/b")
  })

  it("heads an offline batch by its download, its files the transfers", () => {
    const dl = task({
      id: "dl",
      type: "offline.download",
      src: "magnet:?dn=X",
      dst: "/115/dl",
      group: grp(),
    })
    const t1 = task({
      id: "t1",
      type: "offline.transfer",
      src: `/tmp/${UUID}/X/1`,
      dst: "/115/dl/X",
      at: 100,
      group: grp(),
    })
    const g = only([dl, t1])
    expect(g.kind).toBe("offline")
    expect(g.head?.id).toBe("dl")
    expect(g.target.path).toBe("/115/dl")
    expect(ids(g.files)).toEqual(["t1"])
  })

  it("lands a decompress batch where its members went, never the archive's name glued on", () => {
    const ex = task({
      id: "ex",
      type: "archive.extract",
      src: "/a/x.zip",
      dst: "/b",
      group: grp("/a/x.zip"),
    })
    const u = task({
      id: "u",
      type: "archive.upload",
      src: "a.txt",
      dst: "/b/x",
      at: 100,
      group: grp("/a/x.zip"),
    })
    const g = only([ex, u])
    expect(g.head?.id).toBe("ex")
    expect(g.target.path).toBe("/b/x")
  })

  it("says a server-side upload came from the user's computer", () => {
    const u = task({
      id: "u",
      type: "file.upload",
      src: "a.jpg",
      dst: "/up",
      group: { id: "G", name: "photos" },
    })
    const g = only([u])
    expect(g.source).toEqual({ path: "photos", local: true })
    expect(g.target.path).toBe("/up")
  })

  it("takes this tab's own batch with the target it was given", () => {
    const u = task({
      id: "u",
      type: "file.upload",
      src: "pics/a.jpg",
      group: {
        id: "B",
        name: "pics",
        root: "pics",
        target: "/up",
        local: true,
      },
    })
    const g = only([u])
    expect(g.via).toBe("batch")
    expect(g.source).toEqual({ path: "pics", local: true })
    expect(g.target.path).toBe("/up")
  })

  it("keeps the backend's groups apart from the rebuilt ones", () => {
    const tagged = task({
      id: "a",
      type: "file.upload",
      src: "a",
      dst: "/up",
      group: grp(),
    })
    const loose = task({
      id: "b",
      type: "file.upload",
      src: "b",
      dst: "/up",
      at: 100,
    })
    expect(
      groupTasks([tagged, loose])
        .map((g) => g.id)
        .sort(),
    ).toEqual(["g:G", "one:b"])
  })
})

describe("commonFolder", () => {
  it("is the deepest folder holding every path", () => {
    expect(commonFolder(["/b/x", "/b/x/d"])).toBe("/b/x")
    expect(commonFolder(["/b/x"])).toBe("/b/x")
    expect(commonFolder(["/b/x", "/c"])).toBe("/")
    expect(commonFolder([])).toBe("")
  })
})
