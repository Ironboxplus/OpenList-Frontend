import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const fsList = vi.fn()
vi.mock("~/utils", async (orig) => ({
  ...(await orig<typeof import("~/utils")>()),
  fsList: (...a: unknown[]) => fsList(...a),
  fsGet: vi.fn(),
}))
vi.mock("../useRouter", () => ({
  useRouter: () => ({
    pathname: () => "/a/dir",
    to: vi.fn(),
    searchParams: {},
    isShare: () => false,
  }),
}))

import { ObjStore, objStore, setFileShown, setSettings, State } from "~/store"
import { setGlobalPage } from "../usePath"
import { Obj, ObjType } from "~/types"
import { usePath } from "../usePath"

const file = { name: "v.mkv", type: ObjType.VIDEO, is_dir: false } as Obj
const listing = {
  code: 200,
  data: {
    content: [{ name: "w.mkv", type: ObjType.VIDEO, is_dir: false }],
    total: 1,
    readme: "",
    header: "",
    write: false,
    provider: "Local",
  },
}

beforeEach(() => {
  fsList.mockReset()
  fsList.mockResolvedValue(listing)
  ObjStore.setObj(file)
  ObjStore.setState(State.File)
})

describe("is_dir of the current object", () => {
  it("a preview page's background sibling listing leaves the open file a file", async () => {
    const { handleFolder } = usePath()
    await handleFolder("/a/dir", undefined, undefined, false, undefined, true)
    expect(objStore.objs).toHaveLength(1)
    expect(objStore.obj.is_dir).toBe(false)
    expect(objStore.state).toBe(State.File)
  })

  it("entering a folder marks the current object as a folder", async () => {
    const { handleFolder } = usePath()
    await handleFolder("/a/dir")
    expect(objStore.obj.is_dir).toBe(true)
    expect(objStore.state).toBe(State.Folder)
  })

  it("a listing under an open viewer leaves the viewer's file the current object", async () => {
    setFileShown(true)
    try {
      const { handleFolder } = usePath()
      await handleFolder("/a/dir")
      expect(objStore.obj.is_dir).toBe(false)
      expect(objStore.listed).toBe("/a/dir")
      expect(objStore.state).toBe(State.Folder)
    } finally {
      setFileShown(false)
    }
  })

  it("setObjs alone does not touch the current object", () => {
    ObjStore.setObjs([])
    expect(objStore.obj.is_dir).toBe(false)
  })
})

// P4: a refresh keeps the folder in sight, so its rows change in place
describe("refresh", () => {
  const stateWhileListing = async (listed: string) => {
    ObjStore.setState(State.Folder)
    ObjStore.set({ listed })
    let during: State | undefined
    fsList.mockImplementation(async () => {
      during = objStore.state
      return listing
    })
    const { refresh, setPathAs } = usePath()
    setPathAs("/a/dir")
    await refresh()
    return during
  }
  it("lists the folder in sight again without taking it away", async () => {
    expect(await stateWhileListing("/a/dir")).toBe(State.Folder)
  })
  it("a folder not in sight yet still shows the skeleton", async () => {
    expect(await stateWhileListing("/b")).toBe(State.FetchingObjs)
  })
})

// AUDIT 2026-12-23 P0-3 / P0-7: "load more" pages
describe("load more", () => {
  const page = (names: string[], total: number) => ({
    code: 200,
    data: {
      ...listing.data,
      content: names.map((name) => ({
        name,
        type: ObjType.VIDEO,
        is_dir: false,
      })),
      total,
    },
  })
  const within = <T>(p: Promise<T>, ms = 2000) =>
    Promise.race([
      p.then(() => "done" as const),
      new Promise<"hung">((r) => setTimeout(() => r("hung"), ms)),
    ])

  beforeEach(() =>
    setSettings({ pagination_type: "load_more", default_page_size: "1" }),
  )
  afterEach(() => {
    setSettings({ pagination_type: "all" })
    setGlobalPage(1)
  })

  it("a refresh whose next page fails stops asking (it looped for ever)", async () => {
    fsList.mockReset()
    fsList.mockImplementation(
      async (_path: string, _pwd: string, index?: number) => {
        // a real request takes a turn of the event loop: a loop of them must
        // not starve the test's own timer
        await new Promise((r) => setTimeout(r, 0))
        return (index ?? 1) <= 1
          ? page(["a.mkv"], 3)
          : { code: 500, message: "storage down", data: null }
      },
    )
    const { refresh, setPathAs } = usePath()
    setPathAs("/a/dir")
    // three pages were shown before the refresh
    setGlobalPage(3)
    expect(await within(refresh())).toBe("done")
    // page 1, then one try at page 2
    expect(fsList.mock.calls.length).toBeLessThanOrEqual(2)
    expect(objStore.err).toBe("storage down")
    expect(objStore.objs.map((o) => o.name)).toEqual(["a.mkv"])
  })

  it("a refresh whose first page fails asks for no other (P2-10)", async () => {
    fsList.mockReset()
    fsList.mockResolvedValue({ code: 500, message: "storage down", data: null })
    const { refresh, setPathAs } = usePath()
    setPathAs("/a/dir")
    setGlobalPage(3)
    expect(await within(refresh())).toBe("done")
    expect(fsList).toHaveBeenCalledTimes(1)
    expect(objStore.err).toBe("storage down")
  })

  it("a refresh lists every page that was shown, and no more", async () => {
    fsList.mockReset()
    fsList.mockImplementation(
      async (_path: string, _pwd: string, index?: number) =>
        page([`p${index ?? 1}.mkv`], 3),
    )
    const { refresh, setPathAs } = usePath()
    setPathAs("/a/dir")
    setGlobalPage(3)
    expect(await within(refresh())).toBe("done")
    expect(objStore.objs.map((o) => o.name)).toEqual([
      "p1.mkv",
      "p2.mkv",
      "p3.mkv",
    ])
    expect(fsList).toHaveBeenCalledTimes(3)
  })

  it("an empty page that comes as content: null is appended as nothing (it threw)", async () => {
    fsList.mockReset()
    fsList.mockImplementation(
      async (_path: string, _pwd: string, index?: number) =>
        (index ?? 1) <= 1
          ? page(["a.mkv"], 2)
          : { code: 200, data: { ...listing.data, content: null, total: 2 } },
    )
    const { handleFolder, loadMore, setPathAs } = usePath()
    setPathAs("/a/dir")
    await handleFolder("/a/dir")
    await expect(loadMore()).resolves.toBe(true)
    expect(objStore.objs.map((o) => o.name)).toEqual(["a.mkv"])
  })
})
