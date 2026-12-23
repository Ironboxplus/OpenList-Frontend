// Orders of the list and of a group's files. Pure.
//
// Default ("status first"): tiers, then newest first inside a tier, then id,
// so two groups never swap places between polls without a reason:
//   0 running (a stalled one is still running)   1 needs the user (failed
//   files, a media item to correct)   2 waiting   3 ended in the last ten
//   minutes   4 history (folded away below the list).
// Files inside a group: failed, running, waiting, canceled, done; then the
// natural order of their paths (2 before 10), then id.
import type { Group } from "./grouping"
import type { FileState, Summary } from "./summary"

export const collator = new Intl.Collator("zh-CN", {
  numeric: true,
  sensitivity: "base",
})

export type SortKey = "status" | "started" | "progress" | "size" | "name"

/** The keys in menu order, and which way each runs when picked. */
export const SORT_KEYS: readonly { key: SortKey; defaultDesc: boolean }[] = [
  { key: "status", defaultDesc: false },
  { key: "started", defaultDesc: true },
  { key: "progress", defaultDesc: true },
  { key: "size", defaultDesc: true },
  { key: "name", defaultDesc: false },
]

export const isSortKey = (s: unknown): s is SortKey =>
  SORT_KEYS.some((k) => k.key === s)

export const sortKeyInfo = (key: SortKey) =>
  SORT_KEYS.find((k) => k.key === key) ?? SORT_KEYS[0]

/** A group with its summary: what a row shows. */
export interface View {
  id: string
  g: Group
  s: Summary
}

const primary = (a: View, b: View, key: SortKey): number => {
  switch (key) {
    case "status":
      return a.s.tier - b.s.tier
    case "started":
      // both have started (compareViews puts the not-started ones apart)
      return a.s.startedAt! - b.s.startedAt!
    case "progress":
      return a.s.fraction - b.s.fraction
    case "size":
      return a.s.bytesTotal - b.s.bytesTotal
    case "name":
      return collator.compare(a.g.name, b.g.name)
  }
}

const tie = (a: View, b: View): number => {
  // ties: newest first, then a fixed id order
  const c = b.s.createdAt - a.s.createdAt
  if (c !== 0) return c
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
}

export const compareViews =
  (key: SortKey, desc: boolean) =>
  (a: View, b: View): number => {
    if (key === "started") {
      // An operation that has not started has no start time to sort by. (An
      // old backend reports no creation time either, so reading one as a
      // start would put a waiting task first under "newest started".)
      // Whichever way the list runs, those come after every started one,
      // newest-created first among themselves, then by id.
      const sa = a.s.startedAt !== undefined
      const sb = b.s.startedAt !== undefined
      if (sa !== sb) return sa ? -1 : 1
      if (!sa) return tie(a, b)
    }
    const d = primary(a, b, key)
    if (d !== 0) return desc ? -d : d
    return tie(a, b)
  }

const FILE_RANK: Record<FileState, number> = {
  failed: 0,
  running: 1,
  queued: 2,
  canceled: 3,
  done: 4,
}

export interface FileItem {
  id: string
  state: FileState
  path: string
}

export const compareFiles = (a: FileItem, b: FileItem): number =>
  FILE_RANK[a.state] - FILE_RANK[b.state] ||
  collator.compare(a.path, b.path) ||
  (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)

/** How many items sit at a different index in `next` than in `shown`. */
export const movedCount = (
  shown: readonly string[],
  next: readonly string[],
): number => {
  let n = 0
  const pos = new Map(next.map((id, i) => [id, i]))
  shown.forEach((id, i) => {
    if (pos.has(id) && pos.get(id) !== i) n++
  })
  return n
}
