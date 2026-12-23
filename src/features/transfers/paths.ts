// Slash paths as the backend writes them ("/115/电影/合集"). Pure.

export const normalize = (p: string): string => {
  const s = ("/" + p).replace(/\/+/g, "/")
  return s.length > 1 ? s.replace(/\/$/, "") : s
}

export const join = (...parts: (string | undefined)[]): string =>
  normalize(parts.filter((x) => x !== undefined && x !== "").join("/"))

export const basename = (p: string): string => {
  const s = p.replace(/\/+$/, "")
  return s.slice(s.lastIndexOf("/") + 1)
}

export const dirname = (p: string): string => {
  const s = p.replace(/\/+$/, "")
  const i = s.lastIndexOf("/")
  if (i < 0) return ""
  return i === 0 ? "/" : s.slice(0, i)
}

/** `child` below `parent` (not equal to it). */
export const isUnder = (child: string, parent: string): boolean =>
  parent === "/" ? child !== "/" : child.startsWith(parent + "/")

/** The part of `p` below `root`, or `p` itself when it is not under it. */
export const relative = (p: string, root: string): string =>
  isUnder(p, root) ? p.slice(root.length + 1) : p

/** The deepest folder every path is in. */
export const commonDir = (paths: readonly string[]): string => {
  if (paths.length === 0) return ""
  const split = paths.map((p) => dirname(p).split("/"))
  const first = split[0]
  let n = first.length
  for (const s of split) {
    let i = 0
    while (i < n && s[i] === first[i]) i++
    n = i
  }
  return normalize(first.slice(0, n).join("/"))
}
