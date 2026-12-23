// Small pieces of the Artplayer view that must hold whatever the player does.

/**
 * The container type of the file being played: from the name of that file,
 * never from the work's own name. A series or a work with several versions is
 * a folder ("Show.S01"), and its "extension" was taken for the episode's
 * (P1-6). Lower case; empty when the name has none.
 */
export const playbackExt = (path: string): string => {
  const name = path.slice(path.lastIndexOf("/") + 1)
  const dot = name.lastIndexOf(".")
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ""
}

/**
 * The player's last word when it goes away (save where it got to). The
 * player is made after an await in onMount; an onCleanup registered there has
 * no owner and never runs, so the progress of the last seconds was lost
 * (P1-6). The view registers its cleanup synchronously and runs this first,
 * while the player still exists.
 */
export const createLeaveHook = () => {
  let last: (() => void) | undefined
  return {
    set: (fn: () => void) => {
      last = fn
    },
    run: () => {
      const fn = last
      last = undefined
      try {
        fn?.()
      } catch {
        // leaving must not fail on a save
      }
    },
  }
}
