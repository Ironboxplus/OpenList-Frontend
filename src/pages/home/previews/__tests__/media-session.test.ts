// P1-10: the audio preview left its media-session handlers (holding the
// destroyed player) and metadata behind when it went.
import { describe, expect, it, vi } from "vitest"
import { bindMediaSession } from "../media-session"

const fakeSession = () => {
  const handlers = new Map<string, MediaSessionActionHandler | null>()
  return {
    handlers,
    session: {
      metadata: { title: "x" } as unknown as MediaMetadata | null,
      setActionHandler: (a: string, h: MediaSessionActionHandler | null) =>
        handlers.set(a, h),
    } as unknown as MediaSession & { metadata: MediaMetadata | null },
  }
}

describe("bindMediaSession", () => {
  it("drives the player while bound", () => {
    const { session, handlers } = fakeSession()
    const p = { seek: vi.fn(), previous: vi.fn(), next: vi.fn() }
    bindMediaSession(p, session)
    handlers.get("seekto")!({ action: "seekto", seekTime: 42 })
    handlers.get("nexttrack")!({ action: "nexttrack" })
    handlers.get("previoustrack")!({ action: "previoustrack" })
    expect(p.seek).toHaveBeenCalledWith(42)
    expect(p.next).toHaveBeenCalledTimes(1)
    expect(p.previous).toHaveBeenCalledTimes(1)
  })

  it("takes every handler and the metadata back when the player goes", () => {
    const { session, handlers } = fakeSession()
    const unbind = bindMediaSession(
      { seek: vi.fn(), previous: vi.fn(), next: vi.fn() },
      session,
    )
    unbind()
    expect(handlers.get("seekto")).toBeNull()
    expect(handlers.get("nexttrack")).toBeNull()
    expect(handlers.get("previoustrack")).toBeNull()
    expect(session.metadata).toBeNull()
  })

  it("does nothing without a media session", () => {
    expect(() => bindMediaSession({ seek: vi.fn() }, undefined)()).not.toThrow()
  })
})
