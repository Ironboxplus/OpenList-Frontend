import { createSignal, onCleanup, type Accessor } from "solid-js"

/** A media query as a signal; true where the browser cannot tell (tests). */
export const createMediaQuery = (query: string): Accessor<boolean> => {
  if (typeof window === "undefined" || !window.matchMedia) return () => true
  const mq = window.matchMedia(query)
  const [matches, setMatches] = createSignal(mq.matches)
  const on = (e: MediaQueryListEvent) => setMatches(e.matches)
  mq.addEventListener?.("change", on)
  onCleanup(() => mq.removeEventListener?.("change", on))
  return matches
}
