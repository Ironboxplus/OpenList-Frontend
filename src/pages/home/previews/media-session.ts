// What the system's media controls (lock screen, headset keys, the browser's
// media hub) do for a player on this page, and what they show. Everything set
// here is taken back when the player goes: the handlers held the destroyed
// player and its track list (P1-10), and the next page's controls called it.

export interface SessionPlayer {
  seek: (seconds: number) => void
  previous?: () => void
  next?: () => void
}

export interface NowPlaying {
  title: string
  artist?: string
  cover?: string
}

const ACTIONS: MediaSessionAction[] = ["seekto", "previoustrack", "nexttrack"]

const sessionOf = (): MediaSession | undefined =>
  typeof navigator !== "undefined" && "mediaSession" in navigator
    ? navigator.mediaSession
    : undefined

/** Binds the controls to `p`; the returned function unbinds them. */
export const bindMediaSession = (
  p: SessionPlayer,
  session: MediaSession | undefined = sessionOf(),
): (() => void) => {
  if (!session) return () => {}
  const set = (a: MediaSessionAction, h: MediaSessionActionHandler | null) => {
    try {
      session.setActionHandler(a, h)
    } catch {
      // an action this browser does not know
    }
  }
  set("seekto", (e) => {
    if (e.seekTime !== undefined) p.seek(e.seekTime)
  })
  if (p.previous) set("previoustrack", () => p.previous?.())
  if (p.next) set("nexttrack", () => p.next?.())
  return () => {
    for (const a of ACTIONS) set(a, null)
    session.metadata = null
  }
}

/** What the controls show as playing. */
export const showNowPlaying = (
  now: NowPlaying,
  session: MediaSession | undefined = sessionOf(),
) => {
  if (!session || typeof MediaMetadata === "undefined") return
  session.metadata = new MediaMetadata({
    title: now.title,
    artist: now.artist,
    artwork: now.cover ? [{ src: now.cover }] : [],
  })
}
