import { afterEach, describe, expect, it } from "vitest"
import { ObjStore, pageOf, setSingleFileShare, setViewerPath } from "~/store"
import { Obj, ObjType } from "~/types"
import {
  apply,
  dockPath,
  drawable,
  overlay,
  SOUNDING_PREVIEWS,
  takeRestore,
  whereOf,
} from "../state"

const file = (name: string, type: ObjType, size = 10) =>
  ({ name, type, size, is_dir: false }) as Obj

describe("where a file opens", () => {
  it("a video with movi goes to the dock", () => {
    const v = file("a.mp4", ObjType.VIDEO)
    expect(whereOf(v, [{ key: "movi_video" }, { key: "download" }])).toBe(
      "dock",
    )
  })
  it("an image the browser draws goes to the image viewer, HEIF to the document viewer", () => {
    expect(
      whereOf(file("a.jpg", ObjType.IMAGE), [
        { key: "image" },
        { key: "download" },
      ]),
    ).toBe("image")
    expect(drawable(file("a.heic", ObjType.IMAGE))).toBe(false)
    expect(
      whereOf(file("a.heic", ObjType.IMAGE), [
        { key: "image" },
        { key: "download" },
      ]),
    ).toBe("doc")
  })
  it("download first (nothing previews it, or the site downloads by default) is the small dialog", () => {
    expect(
      whereOf(file("a.bin", ObjType.UNKNOWN), [
        { key: "download" },
        { key: "text_editor" },
      ]),
    ).toBe("dialog")
    expect(whereOf(file("a.bin", ObjType.UNKNOWN), [])).toBe("dialog")
  })
  it("an asked-for preview wins", () => {
    const v = file("a.mp4", ObjType.VIDEO)
    const list = [{ key: "movi_video" }, { key: "video" }, { key: "download" }]
    expect(whereOf(v, list, "video")).toBe("doc")
    expect(
      whereOf(
        file("a.bin", ObjType.UNKNOWN),
        [{ key: "download" }, { key: "text_editor" }],
        "text_editor",
      ),
    ).toBe("doc")
    // one it does not have is ignored
    expect(whereOf(v, list, "pdf")).toBe("dock")
  })
})

describe("the scroll a closing viewer gives back", () => {
  afterEach(() => history.replaceState(null, ""))
  it("is the one stamped on the entry Back landed on", () => {
    history.replaceState({ scrollY: 120 }, "")
    expect(takeRestore()).toBe(120)
    // Forward then Back finds it again
    expect(takeRestore()).toBe(120)
  })
  it("is none on an entry reached otherwise", () => {
    history.replaceState({ opened: true }, "")
    expect(takeRestore()).toBeUndefined()
    history.replaceState(null, "")
    expect(takeRestore()).toBeUndefined()
  })
})

describe("the page of an address", () => {
  afterEach(() => {
    setViewerPath(undefined)
    setSingleFileShare(false)
    ObjStore.set({ listed: "", objs: [] })
  })
  it("a file of the listed folder is shown over that folder", () => {
    ObjStore.set({ listed: "/m", objs: [file("a.txt", ObjType.TEXT)] })
    expect(pageOf("/m/a.txt")).toBe("/m")
    expect(pageOf("/m")).toBe("/m")
    // not listed there: a page of its own (a folder, or a file to look up)
    expect(pageOf("/m/b")).toBe("/m/b")
  })
  it("the file a link named is shown over its folder", () => {
    setViewerPath("/x/y.mp4")
    expect(pageOf("/x/y.mp4")).toBe("/x")
  })
  it("a share of one file is its own page", () => {
    setViewerPath("/@s/abc")
    setSingleFileShare(true)
    expect(pageOf("/@s/abc")).toBe("/@s/abc")
  })
})

describe("one player at a time (P1-9)", () => {
  afterEach(() => apply(undefined))
  it("opening the docked video with another player closes the dock", () => {
    apply("/v/a.mp4", "dock")
    expect(dockPath()).toBe("/v/a.mp4")
    apply("/v/a.mp4", "doc", "video", true)
    expect(dockPath()).toBeUndefined()
    expect(overlay()?.path).toBe("/v/a.mp4")
  })
  it("another sounding file over the dock replaces it", () => {
    apply("/v/a.mp4", "dock")
    apply("/v/song.flac", "doc", undefined, true)
    expect(dockPath()).toBeUndefined()
  })
  it("an image or a document over the dock leaves it playing", () => {
    apply("/v/a.mp4", "dock")
    apply("/v/b.jpg", "image")
    expect(dockPath()).toBe("/v/a.mp4")
    apply("/v/c.pdf", "doc", "pdf", false)
    expect(dockPath()).toBe("/v/a.mp4")
  })
  it("knows which previews sound", () => {
    for (const k of ["video", "audio", "aliyun_video", "video360"])
      expect(SOUNDING_PREVIEWS.has(k)).toBe(true)
    for (const k of ["pdf", "image", "markdown", "text_editor"])
      expect(SOUNDING_PREVIEWS.has(k)).toBe(false)
  })
})
