// P1-7: the music player played a song after it was closed (its address
// arrived late), put the previous song's resume position on the next one, and
// looped the list in "none".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  urls: new Map<string, (url: string) => void>(),
  progress: new Map<
    number,
    (r: {
      code: number
      data: { position_ticks: number; played: boolean }
    }) => void
  >(),
}))

vi.mock("~/utils/media_api", () => ({
  getSignedProxyUrl: (path: string) =>
    path.endsWith(".lrc")
      ? Promise.reject(new Error("no lyrics"))
      : new Promise<string>((r) => h.urls.set(path, r)),
  getMediaProgress: (id: number) =>
    new Promise((r) => h.progress.set(id, r as never)),
  saveMediaProgress: () => Promise.resolve(),
}))
vi.mock("~/hooks", () => ({ useT: () => (k: string) => k }))
vi.mock("~/components/OpenWithPlayer", () => ({ OpenWithPlayer: () => null }))

import type { MediaItem } from "~/types"
import {
  closePlayer,
  initAudio,
  nextIndex,
  playNext,
  playTrack,
  playerState,
  setPlayerState,
} from "../player"

const song = (id: number) =>
  ({ id, folder_path: "/music", file_name: `${id}.mp3` }) as MediaItem
const flush = async () => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}

const play = vi.fn(() => Promise.resolve())
beforeEach(() => {
  play.mockClear()
  vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(play)
  vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {})
  vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {})
  h.urls.clear()
  h.progress.clear()
})
afterEach(() => {
  closePlayer()
  vi.restoreAllMocks()
})

describe("music player", () => {
  it("does not start a song whose address arrives after the player closed", async () => {
    const audio = initAudio()
    void playTrack(song(1))
    closePlayer()
    h.urls.get("/music/1.mp3")!("https://x/1.mp3")
    await flush()
    expect(audio.getAttribute("src")).toBeNull()
    expect(play).not.toHaveBeenCalled()
    expect(playerState().playing).toBe(false)
  })

  it("puts a resume position only on the song it belongs to", async () => {
    const audio = initAudio()
    const seeks: number[] = []
    Object.defineProperty(audio, "currentTime", {
      configurable: true,
      get: () => 0,
      set: (v: number) => seeks.push(v),
    })
    Object.defineProperty(audio, "readyState", {
      configurable: true,
      get: () => 0,
    })
    void playTrack(song(1))
    h.urls.get("/music/1.mp3")!("https://x/1.mp3")
    await flush()
    // the user moves on before song 1's position arrives
    void playTrack(song(2))
    h.urls.get("/music/2.mp3")!("https://x/2.mp3")
    await flush()
    h.progress.get(1)!({
      code: 200,
      data: { position_ticks: 100 * 10_000_000, played: false },
    })
    await flush()
    audio.dispatchEvent(new Event("loadedmetadata"))
    expect(seeks).toEqual([])
    // song 2's own position is used
    h.progress.get(2)!({
      code: 200,
      data: { position_ticks: 30 * 10_000_000, played: false },
    })
    await flush()
    audio.dispatchEvent(new Event("loadedmetadata"))
    expect(seeks).toEqual([30])
  })

  it("seeks at once when the position comes after the metadata", async () => {
    const audio = initAudio()
    const seeks: number[] = []
    Object.defineProperty(audio, "currentTime", {
      configurable: true,
      get: () => 0,
      set: (v: number) => seeks.push(v),
    })
    Object.defineProperty(audio, "readyState", {
      configurable: true,
      get: () => HTMLMediaElement.HAVE_METADATA,
    })
    void playTrack(song(3))
    h.urls.get("/music/3.mp3")!("https://x/3.mp3")
    await flush()
    h.progress.get(3)!({
      code: 200,
      data: { position_ticks: 20 * 10_000_000, played: false },
    })
    await flush()
    expect(seeks).toEqual([20])
  })

  it('stops after the last song in "none"', () => {
    setPlayerState((s) => ({
      ...s,
      playlist: [song(1), song(2)],
      currentIndex: 1,
      playing: true,
      loopMode: "none",
    }))
    playNext(true)
    expect(playerState().currentIndex).toBe(1)
    expect(playerState().playing).toBe(false)
    expect(h.urls.size).toBe(0)
  })
})

describe("nextIndex", () => {
  it("plays the list once in none, around in all", () => {
    expect(nextIndex(3, 0, "none", true)).toBe(1)
    expect(nextIndex(3, 2, "none", true)).toBeUndefined()
    expect(nextIndex(3, 2, "none", false)).toBeUndefined()
    expect(nextIndex(3, 2, "all", true)).toBe(0)
  })

  it("repeats one song only when it ended, not on Next", () => {
    expect(nextIndex(3, 1, "one", true)).toBe(1)
    expect(nextIndex(3, 1, "one", false)).toBe(2)
  })

  it("shuffles within the list, and an empty list has no next", () => {
    expect(nextIndex(4, 0, "shuffle", true, () => 0.99)).toBe(3)
    expect(nextIndex(0, 0, "all", true)).toBeUndefined()
  })
})
