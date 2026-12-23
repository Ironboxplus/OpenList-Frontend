// What was learned as the signed-in user goes with them. Every module that
// keeps something per user (listings it has seen, media it fetched, what the
// server can do for an admin, the task lists) registers here how to forget it;
// `endSession` runs all of them and clears me(). utils/request.ts changeToken
// calls it whenever the token changes hands (sign out, sign in as someone
// else, "use as guest", the current device evicted), so no path out of a
// session can leave the last user's identity or data behind (AUDIT
// 2026-12-23 P0-2).
import { setMe, type Me } from "./user"

const resets = new Set<() => void>()

/** Run `fn` when the session ends; returns an unsubscribe. */
export const onSessionEnd = (fn: () => void): (() => void) => {
  resets.add(fn)
  return () => void resets.delete(fn)
}

/** Forget who was signed in and everything kept as them. */
export const endSession = () => {
  setMe({} as Me)
  for (const fn of [...resets]) {
    try {
      fn()
    } catch (e) {
      // one cache that cannot be cleared must not keep the others
      console.error(e)
    }
  }
}
