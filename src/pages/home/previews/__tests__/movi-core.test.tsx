import { render } from "@solidjs/testing-library"
import { batch, createSignal } from "solid-js"
import { afterEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => {
  // a test sets this to hold the subtitle list back (see "late subtitle list")
  const subtitleGate = {
    hold: undefined as undefined | (() => Promise<any> | undefined),
  }
  // /fs/video_play by path: transcoded tiers make a <source> ladder (115)
  const playSources: Record<string, unknown[]> = {}
  return {
    registerJassubHost: vi.fn(async () => {}),
    subtitleGate,
    playSources,
    post: vi.fn(async (url: string, body?: { path?: string }) => {
      if (url === "/fs/video_play")
        return { code: 200, data: playSources[body?.path ?? ""] ?? [] }
      if (url !== "/fs/video_subtitle") return { code: 200, data: [] }
      const held = subtitleGate.hold?.()
      if (held) return held
      return {
        code: 200,
        data: [
          {
            language: "chi",
            title: "[内置字幕]简体",
            url: "https://h/p/s0",
            type: "ass",
            embedded_title: "简体",
            embedded_order: 0,
          },
          {
            language: "",
            title: "m.srt",
            url: "https://h/p/s1",
            type: "srt",
          },
          {
            language: "",
            title: "m.sup",
            url: "https://h/p/s2",
            type: "sup",
          },
        ],
      }
    }),
  }
})
const { registerJassubHost, post, subtitleGate, playSources } = mocks
vi.mock("../movi-jassub", () => ({
  registerJassubHost: mocks.registerJassubHost,
}))
vi.mock("movi-player", () => ({}))
vi.mock("~/hooks", () => ({
  useFetch: (fn: (...a: any[]) => any) => [
    () => false,
    (...a: any[]) => fn(...a),
  ],
}))
vi.mock("~/store", () => ({
  password: () => "",
  setShouldKeepState: vi.fn(),
}))
vi.mock("~/utils", () => ({
  asPreview: (u: string) => u,
  r: { post: mocks.post },
}))

import { MoviCore } from "../movi_core"

const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0))
}

describe("MoviCore", () => {
  afterEach(() => {
    document.body.innerHTML = ""
    subtitleGate.hold = undefined
    for (const k of Object.keys(playSources)) delete playSources[k]
    vi.unstubAllGlobals()
  })

  const mount = async (body?: ArrayBuffer) => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        arrayBuffer: async () =>
          body ?? new TextEncoder().encode("[Script Info]").buffer,
      })),
    )
    const r = render(() => (
      <MoviCore path="/m/a.mkv" rawUrl="http://x/a.mkv" provider="Local" />
    ))
    await settle()
    return r.container.querySelector("movi-player") as HTMLElement
  }

  it("registers the JASSUB host before the first player is built", async () => {
    const el = await mount()
    expect(el).not.toBeNull()
    expect(registerJassubHost).toHaveBeenCalled()
    expect(registerJassubHost.mock.invocationCallOrder[0]).toBeLessThan(
      post.mock.invocationCallOrder[0],
    )
  })

  it("speaks zh-CN whatever the browser's language (v0.4.1-openlist.9)", async () => {
    const languages = vi.spyOn(navigator, "language", "get")
    languages.mockReturnValue("en-US")
    try {
      const el = await mount()
      expect(el.getAttribute("lang")).toBe("zh-CN")
    } finally {
      languages.mockRestore()
    }
  })

  it("gives movi the fallback font for ASS", async () => {
    const el = await mount()
    const v = el.getAttribute("subtitlefallbackfont")!
    expect(v.startsWith("Source Han Sans CN|")).toBe(true)
    expect(v.endsWith("/static/fonts/SourceHanSansCN-Bold.woff2")).toBe(true)
  })

  it("declares ASS as a <track data-format=ass>, SRT as vtt, SUP as sup", async () => {
    const el = await mount()
    const t = Array.from(el.querySelectorAll("track"))
    expect(t.map((x) => x.getAttribute("data-format"))).toEqual([
      "ass",
      "vtt",
      "sup",
    ])
  })

  it("points a UTF-16 .ass track at its UTF-8 copy", async () => {
    const bytes = [0xff, 0xfe]
    for (const ch of "[Script Info]") bytes.push(ch.charCodeAt(0), 0)
    URL.createObjectURL = vi.fn(() => "blob:utf8-copy")
    URL.revokeObjectURL = vi.fn()
    const el = await mount(new Uint8Array(bytes).buffer)
    const [a, b] = Array.from(el.querySelectorAll("track"))
    expect(a.getAttribute("src")).toBe("blob:utf8-copy")
    expect(b.getAttribute("src")).toBe("https://h/p/s1")
  })

  it("keeps the in-band identity on the extracted track", async () => {
    const el = await mount()
    const [a, b] = Array.from(el.querySelectorAll("track"))
    expect(a.getAttribute("data-inband-title")).toBe("简体")
    expect(a.getAttribute("data-inband-order")).toBe("0")
    expect(b.hasAttribute("data-inband-title")).toBe(false)
  })

  it("a build whose UTF-16 check finishes late does not replace the newer one", async () => {
    const utf16 = [0xff, 0xfe]
    for (const ch of "[Script Info]") utf16.push(ch.charCodeAt(0), 0)
    let releaseFirst!: () => void
    let n = 0
    vi.stubGlobal(
      "fetch",
      vi.fn(() => {
        // the first build's .ass check hangs; the second build's returns at once
        if (n++ === 0) {
          return new Promise((res) => {
            releaseFirst = () =>
              res({ arrayBuffer: async () => new Uint8Array(utf16).buffer })
          })
        }
        return Promise.resolve({
          arrayBuffer: async () => new TextEncoder().encode("x").buffer,
        })
      }),
    )
    URL.createObjectURL = vi.fn(() => "blob:first")
    URL.revokeObjectURL = vi.fn()
    const [raw, setRaw] = createSignal("http://x/a.mkv")
    const r = render(() => (
      <MoviCore path="/m/a.mkv" rawUrl={raw()} provider="Local" />
    ))
    await settle()
    setRaw("http://x/b.mkv")
    await settle()
    expect(r.container.querySelectorAll("movi-player").length).toBe(1)
    releaseFirst()
    await settle()
    const players = r.container.querySelectorAll("movi-player")
    expect(players.length).toBe(1)
    expect(players[0].getAttribute("src")).toBe("http://x/b.mkv")
    // the stale build's UTF-8 copy is not made at all, so it cannot leak
    expect(URL.createObjectURL).not.toHaveBeenCalled()
  })

  it("plays the next video on the same element, the old video's tracks gone before its own come", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
    )
    let release!: (v: any) => void
    let n = 0
    subtitleGate.hold = () =>
      n++ === 1 ? new Promise((res) => (release = res)) : undefined
    const [raw, setRaw] = createSignal("http://x/a.mkv")
    const [path, setPath] = createSignal("/m/a.mkv")
    const r = render(() => (
      <MoviCore path={path()} rawUrl={raw()} provider="Local" />
    ))
    await settle()
    const el = r.container.querySelector("movi-player") as HTMLElement
    expect(el.querySelectorAll("track").length).toBe(3)
    // the docked player hands over the path and the stream together
    batch(() => {
      setPath("/m/b.mkv")
      setRaw("http://x/b.mkv")
    })
    await settle()
    // b's subtitle list is still out: a's tracks have already left
    expect(r.container.querySelector("movi-player")).toBe(el)
    expect(el.getAttribute("src")).toBe("http://x/b.mkv")
    expect(el.querySelectorAll("track").length).toBe(0)
    release({
      code: 200,
      data: [
        { language: "", title: "b.srt", url: "https://h/p/b", type: "srt" },
      ],
    })
    await settle()
    expect(
      Array.from(el.querySelectorAll("track")).map((t) =>
        t.getAttribute("src"),
      ),
    ).toEqual(["https://h/p/b"])
  })

  it("starts at startAt on the first video only", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
    )
    const [raw, setRaw] = createSignal("http://x/a.mkv")
    const r = render(() => (
      <MoviCore path="/m/a.mkv" rawUrl={raw()} provider="Local" startAt={42} />
    ))
    await settle()
    const el = r.container.querySelector("movi-player") as HTMLElement
    expect(el.getAttribute("startat")).toBe("42")
    setRaw("http://x/b.mkv")
    await settle()
    expect(el.hasAttribute("startat")).toBe(false)
  })

  // P0-5 (AUDIT_2026-12-23): the effect that declares each video was made
  // after awaiting movi-player, so it had no owner: closed before movi had
  // loaded, the component still built a player and played on, unseen
  it("a player closed while movi-player still loads makes nothing and plays nothing", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
    )
    let release!: () => void
    registerJassubHost.mockImplementationOnce(
      () => new Promise<void>((r) => (release = r)),
    )
    post.mockClear()
    const onPlayer = vi.fn()
    const [raw, setRaw] = createSignal("http://x/a.mkv")
    const view = render(() => (
      <MoviCore
        path="/m/a.mkv"
        rawUrl={raw()}
        provider="Local"
        onPlayer={onPlayer}
      />
    ))
    await settle()
    view.unmount()
    release()
    await settle()
    // and a new video handed to it afterwards is not loaded either
    setRaw("http://x/b.mkv")
    await settle()
    expect(onPlayer).not.toHaveBeenCalled()
    expect(post).not.toHaveBeenCalled()
    expect(document.querySelector("movi-player")).toBeNull()
  })

  it("unmounted while playing: the effect stops with it", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
    )
    const onPlayer = vi.fn()
    const [raw, setRaw] = createSignal("http://x/a.mkv")
    const view = render(() => (
      <MoviCore
        path="/m/a.mkv"
        rawUrl={raw()}
        provider="Local"
        onPlayer={onPlayer}
      />
    ))
    await settle()
    expect(onPlayer).toHaveBeenCalledTimes(1)
    view.unmount()
    post.mockClear()
    setRaw("http://x/b.mkv")
    await settle()
    expect(post).not.toHaveBeenCalled()
    expect(onPlayer).toHaveBeenCalledTimes(1)
  })

  describe("late subtitle list", () => {
    const list = (title: string) => ({
      code: 200,
      data: [{ language: "", title, url: `https://h/p/${title}`, type: "srt" }],
    })
    const okFetch = () =>
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
      )

    it("builds the player while the subtitle request is still pending, then adds the tracks to it", async () => {
      okFetch()
      let release!: (v: any) => void
      subtitleGate.hold = () => new Promise((res) => (release = res))
      const r = render(() => (
        <MoviCore path="/m/a.mkv" rawUrl="http://x/a.mkv" provider="Local" />
      ))
      await settle()
      const el = r.container.querySelector("movi-player") as HTMLElement
      expect(el).not.toBeNull()
      expect(el.querySelectorAll("track").length).toBe(0)

      release(list("late"))
      await settle()
      // the same element, not a rebuilt one
      expect(r.container.querySelector("movi-player")).toBe(el)
      const tracks = Array.from(el.querySelectorAll("track"))
      expect(tracks.map((t) => t.getAttribute("src"))).toEqual([
        "https://h/p/late",
      ])
      expect(tracks[0].getAttribute("label")).toBe("late.srt")
    })

    it("drops a list that arrives after the video has changed", async () => {
      okFetch()
      let release!: (v: any) => void
      let n = 0
      subtitleGate.hold = () =>
        n++ === 0 ? new Promise((res) => (release = res)) : undefined
      const [raw, setRaw] = createSignal("http://x/a.mkv")
      const r = render(() => (
        <MoviCore path="/m/a.mkv" rawUrl={raw()} provider="Local" />
      ))
      await settle()
      setRaw("http://x/b.mkv")
      await settle()
      release(list("stale"))
      await settle()
      const players = r.container.querySelectorAll("movi-player")
      expect(players.length).toBe(1)
      expect(players[0].getAttribute("src")).toBe("http://x/b.mkv")
      // b's own list is the default three tracks; nothing of a's is among them
      const srcs = Array.from(players[0].querySelectorAll("track")).map((t) =>
        t.getAttribute("src"),
      )
      expect(srcs).not.toContain("https://h/p/stale")
      expect(srcs.length).toBe(3)
    })
  })

  // The next episode on the same element, between a <source> ladder (115's
  // transcoded tiers) and a plain src. movi reloads from the children on a
  // microtask after its MutationObserver (MoviElement._watchSourceChildren)
  // and records the outgoing position under the resumekey it holds then; a
  // `src` removed while no <source> child is there clears it to nothing.
  describe("switching between a <source> ladder and a plain src", () => {
    const A = "/tv/[Xspitfire911] Show - 01.mkv"
    const B = "/tv/[Xspitfire911] Show - 02 第二集.mkv"
    const ladder = (name: string) => [
      { resolution: "1080P", definition: 4, url: `https://h/${name}/1.m3u8` },
      { resolution: "720P", definition: 3, url: `https://h/${name}/2.m3u8` },
    ]

    const mountOn = async (path: string, url: string) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => ({ arrayBuffer: async () => new ArrayBuffer(0) })),
      )
      subtitleGate.hold = () => Promise.resolve({ code: 200, data: [] })
      const [video, setVideo] = createSignal({ path, url })
      const r = render(() => (
        <MoviCore
          path={video().path}
          rawUrl={video().url}
          provider="115 Open"
        />
      ))
      await settle()
      const el = r.container.querySelector("movi-player") as HTMLElement
      // the key movi's reload reads: a microtask after the observer's
      const reloads: (string | null)[] = []
      new MutationObserver(() => {
        queueMicrotask(() => reloads.push(el.getAttribute("resumekey")))
      }).observe(el, { childList: true })
      // each write of src, with what the element held at that moment
      const writes: { op: string; sources: number; key: string | null }[] = []
      const note = (op: string) => {
        writes.push({
          op,
          sources: el.querySelectorAll("source").length,
          key: el.getAttribute("resumekey"),
        })
      }
      vi.spyOn(el, "setAttribute").mockImplementation((n, v) => {
        if (n === "src") note("set")
        Element.prototype.setAttribute.call(el, n, v)
      })
      vi.spyOn(el, "removeAttribute").mockImplementation((n) => {
        if (n === "src") note("remove")
        Element.prototype.removeAttribute.call(el, n)
      })
      const switchTo = async (path: string, url: string) => {
        setVideo({ path, url })
        await settle()
      }
      return { el, reloads, writes, switchTo, setVideo, unmount: r.unmount }
    }

    it("ladder to plain src: the ladder and the key leave before src is written", async () => {
      playSources[A] = ladder("a")
      const { el, writes, switchTo } = await mountOn(A, "http://x/a.mkv")
      // the first video on a new element has its key at once
      expect(el.getAttribute("resumekey")).toBe(A)
      expect(el.querySelectorAll("source").length).toBe(3)
      expect(el.hasAttribute("src")).toBe(false)
      await switchTo(B, "http://x/b.mkv")
      expect(writes).toEqual([{ op: "set", sources: 0, key: null }])
      expect(el.getAttribute("src")).toBe("http://x/b.mkv")
      expect(el.querySelector("source")).toBeNull()
      expect(el.hasAttribute("resumekey")).toBe(false)
    })

    it("plain src to ladder: src is removed only once the ladder is in", async () => {
      playSources[B] = ladder("b")
      const { el, reloads, writes, switchTo } = await mountOn(
        A,
        "http://x/a.mkv",
      )
      expect(el.getAttribute("src")).toBe("http://x/a.mkv")
      await switchTo(B, "http://x/b.mkv")
      expect(writes).toEqual([{ op: "remove", sources: 3, key: null }])
      expect(el.hasAttribute("src")).toBe(false)
      expect(reloads).toEqual([null])
      expect(el.getAttribute("resumekey")).toBe(B)
    })

    it("ladder to another ladder: no key during the swap, B's once movi has reloaded", async () => {
      playSources[A] = ladder("a")
      playSources[B] = ladder("b")
      const { el, reloads, switchTo } = await mountOn(A, "http://x/a.mkv")
      expect(el.getAttribute("resumekey")).toBe(A)
      await switchTo(B, "http://x/b.mkv")
      // A's time and paused state are not filed under B (takeDiscardState)
      expect(reloads).toEqual([null])
      expect(el.getAttribute("resumekey")).toBe(B)
      expect(
        Array.from(el.querySelectorAll("source")).map((s) =>
          s.getAttribute("src"),
        ),
      ).toEqual(["http://x/b.mkv", "https://h/b/1.m3u8", "https://h/b/2.m3u8"])
    })

    it("the same video under renewed links keeps its key through the swap", async () => {
      playSources[A] = ladder("a")
      const { el, reloads, switchTo } = await mountOn(A, "http://x/a.mkv")
      playSources[A] = ladder("a2")
      await switchTo(A, "http://x/a2.mkv")
      // position and paused state carry over (resumekey)
      expect(reloads).toEqual([A])
      expect(el.getAttribute("resumekey")).toBe(A)
      expect(el.querySelector("source")?.getAttribute("src")).toBe(
        "http://x/a2.mkv",
      )
    })

    it("the key of a video the mount no longer has is not written", async () => {
      playSources[A] = ladder("a")
      playSources[B] = ladder("b")
      const { el, setVideo, unmount } = await mountOn(A, "http://x/a.mkv")
      // hold the timers back: the mount goes before they fire
      const timers: (() => void)[] = []
      const hold = (fn: () => void) => {
        timers.push(fn)
        return 0
      }
      const real = globalThis.setTimeout
      vi.stubGlobal("setTimeout", hold)
      try {
        setVideo({ path: B, url: "http://x/b.mkv" })
        for (let i = 0; i < 50; i++) await Promise.resolve()
      } finally {
        vi.stubGlobal("setTimeout", real)
      }
      // B is declared, its key still to come
      expect(el.querySelector("source")?.getAttribute("src")).toBe(
        "http://x/b.mkv",
      )
      expect(el.hasAttribute("resumekey")).toBe(false)
      expect(timers.length).toBeGreaterThan(0)
      unmount()
      timers.forEach((fn) => fn())
      expect(el.hasAttribute("resumekey")).toBe(false)
    })
  })
})
