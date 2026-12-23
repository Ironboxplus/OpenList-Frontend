// P1-6: the Artplayer view took the container type from the work's name (a
// folder, for a series) and lost the last progress when it went away (its
// save was registered after an await, with no owner).
import { createRoot, onCleanup } from "solid-js"
import { describe, expect, it, vi } from "vitest"
import { createLeaveHook, playbackExt } from "../playback"

describe("playbackExt", () => {
  it("reads the type from the file played, not from the folder", () => {
    expect(playbackExt("/影视/Show.S01/Show.S01E02.mkv")).toBe("mkv")
    expect(playbackExt("/影视/Show.S01/第2集.MP4")).toBe("mp4")
    // a folder with a dot, a file without an extension
    expect(playbackExt("/影视/Show.S01/episode")).toBe("")
    expect(playbackExt("/a/.hidden")).toBe("")
  })
})

describe("createLeaveHook", () => {
  it("saves on leaving even when the save was set after an await", async () => {
    const save = vi.fn()
    let dispose!: () => void
    let destroyed = false
    let mounted!: Promise<void>
    createRoot((d) => {
      dispose = d
      const leave = createLeaveHook()
      let player: { at: number } | undefined
      mounted = (async () => {
        await Promise.resolve()
        player = { at: 42 }
        leave.set(() => save(player?.at))
      })()
      onCleanup(() => {
        leave.run()
        player = undefined
        destroyed = true
      })
    })
    await mounted
    dispose()
    expect(destroyed).toBe(true)
    // run while the player still existed, with where it got to
    expect(save).toHaveBeenCalledWith(42)
  })

  it("runs once, and a failing save does not break leaving", () => {
    const leave = createLeaveHook()
    const fn = vi.fn(() => {
      throw new Error("offline")
    })
    leave.set(fn)
    expect(() => leave.run()).not.toThrow()
    leave.run()
    expect(fn).toHaveBeenCalledTimes(1)
  })
})
