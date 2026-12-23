// Tasks → one entry per user operation. Pure.
//
// The order of evidence, strongest first:
//   1. task.group (backend group_id / group_name / group_root, or the browser
//      upload batch): the members are taken as is; which of them is the head
//      (the download, the extract, the folder copied) and where the batch
//      goes is read per kind, the same way as for old backends below.
//   2. A sync job is one entry by itself.
//   3. Old backends send neither, so the batch is rebuilt from what they do
//      send, using how OP creates the tasks:
//      - copy / move (internal/fs/copy_move.go): the folder's task runs first
//        and spawns one task per entry, whose source is below the folder's and
//        whose destination is the folder's destination + the folder's name +
//        the path in between. That is a tree; its root is the operation.
//      - offline download (internal/offline_download/tool/add.go): every
//        download gets its own temp folder named by a fresh UUID; all its
//        transfer tasks read from below it. The download itself is the latest
//        one whose destination holds theirs and that ended before they began.
//      - decompress (internal/fs/archive.go): the extract task, then one upload
//        per member into the extract's destination.
//      - plain server-side uploads: same destination, started within 10 s of
//        each other.
//   4. Anything left is a group of one.
import type {
  MediaScanJob,
  SyncSnapshot,
  UnifiedTask,
} from "~/platform/contracts/task"
import { basename, commonDir, dirname, isUnder, join, relative } from "./paths"

export type Kind =
  "upload" | "copy" | "move" | "offline" | "decompress" | "sync" | "other"

/** What the grouping was based on (a guess by time explains itself). */
export type Via =
  | "group_id"
  | "batch"
  | "sync"
  | "tree"
  | "temp-dir"
  | "extract"
  | "time"
  | "single"

export interface Place {
  path: string
  /** On the user's computer (a browser upload, or one through the server). */
  local?: boolean
}

/** One user operation: a folder copied, a batch uploaded, a download. */
export interface Group {
  /** Stable across polls (it keys the row). */
  id: string
  via: Via
  kind: Kind
  name: string
  source: Place
  target: Place
  /** The task that started it (the folder copied, the download, the extract). */
  head?: UnifiedTask
  /** Tasks of the sub-folders a folder copy made: not files. */
  folders: UnifiedTask[]
  /** The files: what the counts, the bar and the file list are made of. */
  files: UnifiedTask[]
  members: UnifiedTask[]
  mediaScan?: MediaScanJob
  sync?: SyncSnapshot
}

export const kindOf = (type: string): Kind => {
  if (type === "file.upload") return "upload"
  if (type === "file.copy") return "copy"
  if (type === "file.move") return "move"
  if (type.startsWith("offline.")) return "offline"
  if (type.startsWith("archive.")) return "decompress"
  if (type.startsWith("sync.")) return "sync"
  return "other"
}

// The temp folder of an offline download. A Windows server writes its own
// temp paths with "\" (TempDir is a local path there), so both separators.
export const UUID_DIR =
  /^(.*[\\/][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:[\\/]|$)/i
export const UPLOAD_WINDOW_MS = 10_000

const at = (t: UnifiedTask) => Date.parse(t.startedAt ?? t.createdAt)
const ended = (t: UnifiedTask) => Date.parse(t.endedAt ?? t.updatedAt)

/** The name a download link carries: the magnet's dn=, else the last path part. */
export const nameFromUrl = (url: string | undefined): string | undefined => {
  if (!url) return undefined
  const dn = url.match(/[?&]dn=([^&]+)/)
  if (dn) {
    try {
      return decodeURIComponent(dn[1].replace(/\+/g, " "))
    } catch {
      return dn[1]
    }
  }
  const clean = url.split(/[?#]/)[0]
  const last = clean.slice(clean.lastIndexOf("/") + 1)
  try {
    return decodeURIComponent(last) || undefined
  } catch {
    return last || undefined
  }
}

const isCopyMove = (t: UnifiedTask) =>
  t.type === "file.copy" || t.type === "file.move"

/** Folder tasks of a copy / move: some other member's source is below theirs. */
const folderTasks = (members: readonly UnifiedTask[]): Set<UnifiedTask> => {
  const above = new Set<string>()
  for (const t of members) {
    if (!isCopyMove(t)) continue
    let d = t.source ? dirname(t.source.path) : ""
    while (d && d !== "/") {
      above.add(d)
      d = dirname(d)
    }
  }
  return new Set(
    members.filter(
      (t) => isCopyMove(t) && t.source && above.has(t.source.path),
    ),
  )
}

export const commonFolder = (paths: readonly string[]): string =>
  paths.length === 0 ? "" : commonDir(paths.map((p) => `${p}/x`))

interface MakeGroup {
  id: string
  via: Via
  kind?: Kind
  members: UnifiedTask[]
  head?: UnifiedTask
  name: string
  source: Place
  target: Place
}

const makeGroup = (o: MakeGroup): Group => {
  const folders = folderTasks(o.members)
  let files = o.members.filter((t) => !folders.has(t) && t !== o.head)
  if (files.length === 0) files = o.head ? [o.head] : o.members
  const first = o.head ?? o.members[0]
  return {
    id: o.id,
    via: o.via,
    kind: o.kind ?? kindOf(first.type),
    name: o.name,
    source: o.source,
    target: o.target,
    head: o.head,
    folders: [...folders],
    files,
    members: o.members,
    mediaScan:
      o.head?.mediaScan ?? o.members.find((t) => t.mediaScan)?.mediaScan,
    sync: undefined,
  }
}

const syncGroup = (t: UnifiedTask): Group => {
  const snap = t.legacy.kind === "sync" ? t.legacy.snapshot : undefined
  const src = snap?.spec.src ?? t.source?.path ?? ""
  return {
    id: t.id,
    via: "sync",
    kind: "sync",
    name: basename(src) || src,
    source: { path: src },
    target: { path: snap?.spec.dst ?? t.destination?.path ?? "" },
    head: t,
    folders: [],
    files: [],
    members: [t],
    mediaScan: undefined,
    sync: snap,
  }
}

/** Where a copy / move lands: below the destination, under the folder's own name. */
export const landing = (root: UnifiedTask): string =>
  root.destination
    ? join(root.destination.path, basename(root.source?.path ?? ""))
    : ""

const dstsOf = (list: readonly UnifiedTask[]): string[] =>
  list.flatMap((t) => (t.destination?.path ? [t.destination.path] : []))

/**
 * A batch the backend (group_id) or this tab (batchId) marked. `g.root` is
 * only ever where the operation reads from (the folder or file copied, the
 * archive, the folder picked on this computer); where it writes to comes from
 * the tasks themselves, or, for this tab's uploads, `g.target`.
 */
const taggedGroup = (id: string, members: UnifiedTask[]): Group => {
  const g = members[0].group!
  const kind = kindOf(members[0].type)
  const base = {
    id,
    via: "group_id" as Via,
    kind,
    members,
    name: g.name || basename(g.root ?? "") || id,
  }

  if (g.local) {
    return makeGroup({
      ...base,
      via: "batch",
      source: { path: g.root || g.name || "", local: true },
      target: { path: g.target ?? "" },
    })
  }

  switch (kind) {
    case "offline": {
      // the download's own record is not a file: its total is the sum of
      // the transfers it made, which are the files
      const head = members.find((t) => t.type === "offline.download")
      return makeGroup({
        ...base,
        head,
        source: head?.source ?? { path: g.root || "" },
        target: head?.destination ?? { path: commonFolder(dstsOf(members)) },
      })
    }
    case "decompress": {
      // the extract task is the archive, not a file; the folder is where
      // its members went (the extract's destination + the archive's name),
      // never the archive's name glued onto the destination
      const head = members.find((t) => t.type === "archive.extract")
      return makeGroup({
        ...base,
        head,
        source: head?.source ?? { path: g.root || "" },
        target: {
          path:
            commonFolder(dstsOf(members.filter((t) => t !== head))) ||
            head?.destination?.path ||
            "",
        },
      })
    }
    case "copy":
    case "move": {
      const folders = folderTasks(members)
      const root = g.root
        ? members.find((t) => t.source?.path === g.root)
        : undefined
      // only a folder that spawned the others heads the batch; a single file
      // is its own file, and in a flat multi-select nothing heads it
      const head =
        root && (folders.has(root) || members.length === 1) ? root : undefined
      // A folder copied with children lands where its children went: their
      // destinations are below the folder's landing place, under whatever
      // name it was given (a copy that renamed it, DstName, lands under the
      // new name, not under the source's). Only when the children tell
      // nothing is the landing place worked out from the folder itself.
      const target =
        head && members.length > 1
          ? commonFolder(dstsOf(members.filter((t) => t !== head))) ||
            landing(head)
          : (head?.destination?.path ?? commonFolder(dstsOf(members)))
      return makeGroup({
        ...base,
        head,
        source: g.root
          ? { path: g.root }
          : (head?.source ?? {
              path: commonFolder(
                members
                  .map((t) => dirname(t.source?.path ?? ""))
                  .filter(Boolean),
              ),
            }),
        target: { path: target },
      })
    }
    case "upload":
      // a server-side upload: the files came from the user's computer
      // through the server; the destination folder is not a source
      return makeGroup({
        ...base,
        source: {
          path: g.root || g.name || "",
          local: true,
        },
        target: { path: commonFolder(dstsOf(members)) },
      })
    default:
      return makeGroup({
        ...base,
        source: { path: g.root || "" },
        target: { path: commonFolder(dstsOf(members)) },
      })
  }
}

const single = (t: UnifiedTask): Group =>
  makeGroup({
    id: `one:${t.id}`,
    via: "single",
    members: [t],
    head: t.type === "offline.download" ? t : undefined,
    name:
      t.type === "offline.download"
        ? (nameFromUrl(t.source?.path) ?? t.id)
        : basename(t.source?.path ?? "") ||
          (t.legacy.kind === "tache" ? t.legacy.name : "") ||
          t.id,
    source: t.source ?? { path: "" },
    target: t.destination ?? { path: "" },
  })

const treeGroups = (list: UnifiedTask[]): Group[] => {
  const parent = new Map<UnifiedTask, UnifiedTask>()
  for (const b of list) {
    let best: UnifiedTask | undefined
    for (const a of list) {
      if (a === b || !a.source || !b.source || !a.destination || !b.destination)
        continue
      if (!isUnder(b.source.path, a.source.path)) continue
      if (
        a.source.storage !== b.source.storage ||
        a.destination.storage !== b.destination.storage
      )
        continue
      const between = dirname(relative(b.source.path, a.source.path))
      const expect = join(a.destination.path, basename(a.source.path), between)
      if (expect !== b.destination.path) continue
      // the folder's task ran before the tasks it made
      if (at(a) > at(b) + 1000) continue
      if (
        !best ||
        a.source.path.length > best.source!.path.length ||
        (a.source.path.length === best.source!.path.length && at(a) > at(best))
      )
        best = a
    }
    if (best) parent.set(b, best)
  }
  const rootOf = (t: UnifiedTask) => {
    let r = t
    const seen = new Set<UnifiedTask>()
    while (parent.has(r) && !seen.has(r)) {
      seen.add(r)
      r = parent.get(r)!
    }
    return r
  }
  const buckets = new Map<UnifiedTask, UnifiedTask[]>()
  for (const t of list) {
    const r = rootOf(t)
    buckets.set(r, [...(buckets.get(r) ?? []), t])
  }
  return [...buckets].map(([root, members]) =>
    members.length > 1
      ? makeGroup({
          id: `tree:${root.id}`,
          via: "tree",
          members,
          head: root,
          name: basename(root.source!.path),
          source: { path: root.source!.path },
          target: { path: landing(root) },
        })
      : single(root),
  )
}

const offlineGroups = (
  downloads: UnifiedTask[],
  transfers: UnifiedTask[],
): Group[] => {
  const used = new Set<UnifiedTask>()
  const out: Group[] = []
  const byTemp = new Map<string, UnifiedTask[]>()
  for (const t of transfers) {
    const m = t.source?.path.match(UUID_DIR)
    const key = m ? m[1] : `one:${t.id}`
    byTemp.set(key, [...(byTemp.get(key) ?? []), t])
  }
  for (const [key, members] of byTemp) {
    const begin = Math.min(...members.map(at))
    const dsts = members.map((m) => m.destination?.path ?? "")
    let dl: UnifiedTask | undefined
    for (const d of downloads) {
      if (used.has(d) || !d.destination) continue
      const dst = d.destination.path
      const holds = dsts.every((p) => p === dst || isUnder(p, dst))
      if (!holds || ended(d) > begin + 5000) continue
      if (!dl || ended(d) > ended(dl)) dl = d
    }
    if (dl) used.add(dl)
    const top = members[0].source?.path.slice(key.length + 1).split(/[\\/]/)[0]
    out.push(
      makeGroup({
        id: dl ? `dl:${dl.id}` : `temp:${key}`,
        via: "temp-dir",
        kind: "offline",
        members: dl ? [dl, ...members] : members,
        head: dl,
        name:
          nameFromUrl(dl?.source?.path) ||
          top ||
          basename(key.replace(/\\/g, "/")),
        source: dl?.source ?? { path: key },
        target: { path: dl?.destination?.path ?? commonFolder(dsts) },
      }),
    )
  }
  for (const d of downloads) {
    if (used.has(d)) continue
    out.push(
      makeGroup({
        id: `dl:${d.id}`,
        via: "single",
        kind: "offline",
        members: [d],
        head: d,
        name: nameFromUrl(d.source?.path) ?? d.id,
        source: d.source ?? { path: "" },
        target: d.destination ?? { path: "" },
      }),
    )
  }
  return out
}

const extractGroups = (
  extracts: UnifiedTask[],
  uploads: UnifiedTask[],
): Group[] => {
  const owner = new Map<UnifiedTask, UnifiedTask>()
  for (const u of uploads) {
    let best: UnifiedTask | undefined
    for (const e of extracts) {
      if (!e.destination || !u.destination) continue
      const p = u.destination.path
      if (p !== e.destination.path && !isUnder(p, e.destination.path)) continue
      if (at(e) > at(u) + 1000) continue
      if (!best || at(e) > at(best)) best = e
    }
    if (best) owner.set(u, best)
  }
  const out: Group[] = []
  for (const e of extracts) {
    const ups = uploads.filter((u) => owner.get(u) === e)
    out.push(
      makeGroup({
        id: `zip:${e.id}`,
        via: ups.length ? "extract" : "single",
        kind: "decompress",
        members: [e, ...ups],
        head: e,
        name: basename(e.source?.path ?? "") || e.id,
        source: e.source ?? { path: "" },
        target: {
          path: commonFolder(dstsOf(ups)) || e.destination?.path || "",
        },
      }),
    )
  }
  for (const u of uploads) if (!owner.has(u)) out.push(single(u))
  return out
}

const uploadGroups = (uploads: UnifiedTask[]): Group[] => {
  const out: Group[] = []
  const byDst = new Map<string, UnifiedTask[][]>()
  for (const u of [...uploads].sort((a, b) => at(a) - at(b))) {
    // an upload task's destination is the folder it writes into
    const k = u.destination?.path ?? ""
    const runs = byDst.get(k) ?? []
    const run = runs[runs.length - 1]
    if (run && at(u) - at(run[run.length - 1]) <= UPLOAD_WINDOW_MS) run.push(u)
    else runs.push([u])
    byDst.set(k, runs)
  }
  for (const [dst, runs] of byDst) {
    for (const run of runs) {
      out.push(
        run.length === 1
          ? single(run[0])
          : makeGroup({
              id: `up:${run[0].id}`,
              via: "time",
              members: run,
              // the page says "<folder> · N files" (groupTitle)
              name: basename(dst) || dst,
              // the files came from the uploader's computer; how many is
              // what the page can say of it (an empty path)
              source: { path: "", local: true },
              target: { path: dst },
            }),
      )
    }
  }
  return out
}

const KNOWN = new Set([
  "file.copy",
  "file.move",
  "offline.download",
  "offline.transfer",
  "archive.extract",
  "archive.upload",
  "file.upload",
])

/** All tasks → groups (unsorted). */
export const groupTasks = (tasks: readonly UnifiedTask[]): Group[] => {
  const out: Group[] = []
  const tagged = new Map<string, UnifiedTask[]>()
  const rest: UnifiedTask[] = []
  for (const t of tasks) {
    if (t.legacy.kind === "sync") out.push(syncGroup(t))
    else if (t.group?.id) {
      tagged.set(t.group.id, [...(tagged.get(t.group.id) ?? []), t])
    } else rest.push(t)
  }
  for (const [id, members] of tagged) out.push(taggedGroup(`g:${id}`, members))

  const of = (type: string) => rest.filter((t) => t.type === type)
  out.push(...treeGroups(of("file.copy")))
  out.push(...treeGroups(of("file.move")))
  out.push(...offlineGroups(of("offline.download"), of("offline.transfer")))
  out.push(...extractGroups(of("archive.extract"), of("archive.upload")))
  out.push(...uploadGroups(of("file.upload")))
  for (const t of rest) if (!KNOWN.has(t.type)) out.push(single(t))
  return out
}
