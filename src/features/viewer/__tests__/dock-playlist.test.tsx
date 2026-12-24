import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The docked player's queue: movi's own previous/next (its bar buttons,
// Shift+N/P while it has the focus) step from `playlistIndex`, and an item it
// moves to is loaded by the dock (`itemchange`, cancelled).
const h = vi.hoisted(() => ({
  fsGet: vi.fn(),
  player: undefined as any,
  /** The path MoviCore was last handed. */
  moviPath: undefined as undefined | (() => string),
  objStore: { listed: "/tv", objs: [] as any[] },
}))

vi.mock("../state", async () => {
  const { createSignal } = await import("solid-js")
  const [dockPath, setDockPath] = createSignal<string>()
  return {
    dockPath,
    __setDockPath: setDockPath,
    // the router's part: the address changes, the dock follows it
    openPath: vi.fn((p: string) => setDockPath(p)),
    closeCurrent: vi.fn(),
    dialogPath: () => undefined,
    overlay: () => undefined,
    entryOf: (p?: string) =>
      p ? h.objStore.objs.find((o) => `/tv/${o.name}` === p) : undefined,
    folderOf: (p: string) => p.slice(0, p.lastIndexOf("/")) || "/",
    sibling: () => undefined,
    step: () => false,
    takeRestore: () => undefined,
  }
})
vi.mock("~/features/media/state", async () => {
  const { createSignal } = await import("solid-js")
  const [media, setMedia] = createSignal<{ path: string; fs: any }>()
  return {
    mediaFs: () => media()?.fs,
    mediaPath: () => media()?.path,
    __setMedia: setMedia,
  }
})
vi.mock("~/pages/home/previews/movi_core", () => ({
  MoviCore: (props: any) => {
    const el = document.createElement("div") as any
    el.playlist = []
    el.playlistIndex = -1
    el.paused = true
    el.play = async () => {}
    el.pause = () => {}
    h.player = el
    h.moviPath = () => props.path
    props.onPlayer(el)
    return el
  },
}))
vi.mock("~/hooks", () => ({
  useT: () => (k: string) => k,
  useRouter: () => ({ isShare: () => false }),
  useDownload: () => ({ downloadObjs: vi.fn() }),
}))
vi.mock("~/store", () => ({
  downloadDenied: () => true,
  objStore: h.objStore,
  password: () => "",
  singleFileShare: () => false,
}))
vi.mock("~/utils", () => ({
  fsGet: h.fsGet,
  notify: { error: vi.fn() },
  pathJoin: (...p: string[]) => p.join("/").replace(/\/{2,}/g, "/"),
}))
vi.mock("~/utils/cn", () => ({
  cn: (...a: unknown[]) => a.filter(Boolean).join(" "),
}))
vi.mock("~/platform/motion", () => ({ MotionTokens: { options: {} } }))
vi.mock("../motion", () => ({
  boxOf: () => ({ left: 0, top: 0, width: 0, height: 0 }),
  isPhone: () => false,
  run: async () => {},
  shellTop: () => 0,
}))
vi.mock("../auto-next", () => ({ autoNext: () => false }))
vi.mock("../ViewerMore", () => ({
  ToolButton: (p: any) => {
    const b = document.createElement("button")
    if (p.testid) b.dataset.testid = p.testid
    b.addEventListener("click", () => p.onClick())
    return b
  },
  ViewerMore: () => null,
}))
vi.mock("solid-icons/tb", () => {
  const icon = () => null
  return {
    TbArrowBarToUp: icon,
    TbDownload: icon,
    TbPlayerPauseFilled: icon,
    TbPlayerPlayFilled: icon,
    TbPlayerSkipBackFilled: icon,
    TbPlayerSkipForwardFilled: icon,
    TbX: icon,
  }
})

import * as mediaState from "~/features/media/state"
import { Dock } from "../Dock"
import * as state from "../state"

const setDockPath = (p: string | undefined) =>
  (state as any).__setDockPath(p) as void
const setMedia = (v: { path: string; fs: any } | undefined) =>
  (mediaState as any).__setMedia(v) as void

const NAMES = [
  "[Xspitfire911] Show - 01.mkv",
  "[Xspitfire911] Show - 02 第二集.mkv",
  "[Xspitfire911] Show - 03.mkv",
]
const pathOf = (i: number) => `/tv/${NAMES[i]}`

class NoIntersections {
  observe() {}
  disconnect() {}
}

const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0))
}

describe("Dock: movi's queue follows the address", () => {
  beforeEach(() => {
    vi.stubGlobal("IntersectionObserver", NoIntersections)
    h.objStore.objs = NAMES.map((name) => ({ name, is_dir: false, type: 2 }))
    setMedia({
      path: "/tv",
      fs: {
        episodes: NAMES.map((file_name, i) => ({ file_name, episode: i + 1 })),
      },
    })
    h.fsGet.mockImplementation(async (p: string) => ({
      code: 200,
      data: { raw_url: `http://x${p}`, provider: "115 Open" },
    }))
  })
  afterEach(() => {
    cleanup()
    setDockPath(undefined)
    setMedia(undefined)
    h.fsGet.mockReset()
    vi.mocked(state.openPath).mockClear()
    vi.unstubAllGlobals()
  })

  const mount = async (at: number) => {
    const r = render(() => <Dock />)
    setDockPath(pathOf(at))
    await settle()
    expect(h.player.playlist.map((i: any) => i.id)).toEqual(
      NAMES.map((_, i) => pathOf(i)),
    )
    expect(h.player.playlistIndex).toBe(at)
    return r
  }

  it("an episode clicked moves the index at once, before its fs/get answers", async () => {
    await mount(0)
    // the next fs/get does not answer: the index cannot wait for it
    h.fsGet.mockImplementation(() => new Promise(() => {}))
    const eps = document.querySelectorAll('[data-testid="episode-bar"] button')
    expect(eps.length).toBe(3)
    fireEvent.click(eps[2])
    expect(state.openPath).toHaveBeenCalledWith(pathOf(2), { replace: true })
    expect(state.dockPath()).toBe(pathOf(2))
    await settle()
    // fs/get is still out; movi's previous from here is the 2nd episode
    expect(h.player.playlistIndex).toBe(2)
    expect(h.moviPath!()).toBe(pathOf(0))
  })

  it("movi's next (itemchange) is loaded by the dock and keeps the index", async () => {
    await mount(0)
    // movi has moved its index before it announces the item
    h.player.playlistIndex = 1
    const e = new CustomEvent("itemchange", {
      cancelable: true,
      detail: { index: 1, previousIndex: 0, item: { id: pathOf(1) } },
    })
    h.player.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    expect(state.openPath).toHaveBeenCalledWith(pathOf(1), { replace: true })
    expect(state.dockPath()).toBe(pathOf(1))
    await settle()
    expect(h.player.playlistIndex).toBe(1)
    expect(h.moviPath!()).toBe(pathOf(1))
  })

  it("an itemchange to the video already open navigates nowhere", async () => {
    await mount(1)
    const e = new CustomEvent("itemchange", {
      cancelable: true,
      detail: { index: 1, previousIndex: 1, item: { id: pathOf(1) } },
    })
    h.player.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    expect(state.openPath).not.toHaveBeenCalled()
  })

  it("reopened on another video, the element is not handed the closed one again", async () => {
    await mount(0)
    expect(h.moviPath!()).toBe(pathOf(0))
    setDockPath(undefined)
    await settle()
    expect(h.moviPath!()).toBe("")
    // the next answer is slow: until it comes, nothing is declared
    let answer!: (v: unknown) => void
    h.fsGet.mockImplementation(() => new Promise((r) => (answer = r)))
    setDockPath(pathOf(2))
    await settle()
    expect(h.moviPath!()).toBe("")
    expect(h.player.playlistIndex).toBe(2)
    answer({ code: 200, data: { raw_url: "http://x/3", provider: "Local" } })
    await settle()
    expect(h.moviPath!()).toBe(pathOf(2))
  })
})
