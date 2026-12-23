// What a row's buttons do, for the Transfers page and the Task Center alike:
// retry, cancel and clear show at once and are sent COMMIT_MS later unless
// the toast's Undo comes first; the rest go to the media library, the file
// browser or the sync job.
import { createSignal, onCleanup } from "solid-js"
import { toast } from "~/components/ui/toast"
import {
  canOpenScanItem,
  correctScanItem,
  openScanItem,
} from "~/features/media/scan-actions"
import type { SyncSnapshot, UnifiedTask } from "~/platform/contracts/task"
import { basename, dirname } from "../paths"
import type { View } from "../sorting"
import { COMMIT_MS, type StagedAction } from "../staged"
import type { StagedHandle, TransfersStore } from "../store"
import type { Ops } from "./context"
import { fmtInt, groupTitle, tk, type T } from "./text"
import { syncJobOf } from "./views"

export type ActionStore = Pick<TransfersStore, "stage" | "act" | "detail">

const FLASH_MS = 1300

export const createFlash = () => {
  const [flash, setFlash] = createSignal<ReadonlySet<string>>(new Set())
  let timer: ReturnType<typeof setTimeout> | undefined
  const flashRows = (ids: readonly string[]) => {
    clearTimeout(timer)
    setFlash(new Set<string>())
    const on = () => setFlash(new Set(ids))
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(on)
    else on()
    timer = setTimeout(() => setFlash(new Set<string>()), FLASH_MS)
  }
  onCleanup(() => clearTimeout(timer))
  return { flashing: (id: string) => flash().has(id), flashRows }
}

const verbOf = (t: T, v: View) => {
  const k = v.g.kind
  return tk(
    t,
    k === "upload" ||
      k === "copy" ||
      k === "move" ||
      k === "offline" ||
      k === "decompress"
      ? `redo.${k}`
      : "redo.other",
  )
}

/**
 * Where a row's source is in the file browser. A single file's copy or move,
 * and an archive being extracted, start from a file: its folder opens with
 * it lit (P2-8; the file's own path opened as a folder, which it is not).
 * Every other source is a folder.
 */
export const sourceTarget = (v: View): { dir: string; highlight?: string } => {
  const p = v.g.source.path
  if (v.g.via !== "single" && v.g.kind !== "decompress") return { dir: p }
  const name = basename(p)
  return name ? { dir: dirname(p) || "/", highlight: name } : { dir: p }
}

const mediaItem = (v: View) => {
  const item = v.s.media?.item
  return item && canOpenScanItem(item) ? item : undefined
}

export const createTransferActions = (o: {
  t: T
  store: ActionStore
  flashRows: (ids: readonly string[]) => void
  /** Go to a folder in the file browser, with one of its entries lit. */
  open: (dir: string, highlight?: string) => void
  /** A row is about to leave the list (its drawer should close). */
  onRemoveGroup?: (v: View) => void
}): Pick<
  Ops,
  | "retry"
  | "cancel"
  | "clear"
  | "removeGroup"
  | "correct"
  | "canOpenMedia"
  | "openMedia"
  | "open"
  | "openSource"
  | "canStopSync"
  | "stopSync"
  | "syncSnapshot"
> & {
  run: (
    action: StagedAction,
    ids: readonly string[],
    title: (n: number) => string,
    description: string,
    rowIds: readonly string[],
  ) => StagedHandle
} => {
  const { t, store } = o
  const secs = COMMIT_MS / 1000

  /** Stage, flash the rows, and offer Undo for as long as it waits. */
  const run = (
    action: StagedAction,
    ids: readonly string[],
    title: (n: number) => string,
    description: string,
    rowIds: readonly string[],
  ) => {
    const handle = store.stage(action, ids)
    if (!handle.count) return handle
    o.flashRows(rowIds)
    toast.show({
      kind: "info",
      title: title(handle.count),
      description,
      duration: COMMIT_MS,
      action: {
        label: tk(t, "toast.undo"),
        onClick: () => {
          if (handle.undo()) o.flashRows(rowIds)
        },
      },
    })
    void handle.sent.then((r) => {
      if (r.notStopped > 0)
        toast.show({
          kind: "warning",
          title: tk(t, "toast.not_stopped", { n: fmtInt(r.notStopped) }),
        })
    })
    return handle
  }

  const ids = (files: readonly UnifiedTask[]) => files.map((f) => f.id)

  return {
    run,
    retry: (v, files, why) =>
      void run(
        "retry",
        ids(files),
        (n) =>
          why === "stalled"
            ? n === 1
              ? tk(t, "toast.retried_stalled_one")
              : tk(t, "toast.retried_stalled", { n: fmtInt(n) })
            : tk(t, "toast.retried", { n: fmtInt(n) }),
        tk(t, "toast.retried_desc", {
          name: groupTitle(t, v.g),
          s: secs,
          verb: verbOf(t, v),
        }),
        [v.id],
      ),
    cancel: (v, files) =>
      void run(
        "cancel",
        ids(files),
        (n) => tk(t, "toast.canceled", { n: fmtInt(n) }),
        tk(t, "toast.canceled_desc", { s: secs }),
        [v.id],
      ),
    clear: (v, files) =>
      void run(
        "delete",
        ids(files),
        (n) => tk(t, "toast.cleared", { n: fmtInt(n) }),
        tk(t, "toast.cleared_desc", { s: secs }),
        [v.id],
      ),
    removeGroup: (v) => {
      o.onRemoveGroup?.(v)
      void run(
        "delete",
        ids(v.g.members),
        () => tk(t, "toast.removed", { name: groupTitle(t, v.g) }),
        tk(t, "toast.removed_desc", { s: secs }),
        [],
      )
    },
    canOpenMedia: (v) => !!mediaItem(v),
    correct: (v) => {
      const item = mediaItem(v)
      if (item) correctScanItem(item)
    },
    openMedia: (v) => {
      const item = mediaItem(v)
      if (item) openScanItem(item)
    },
    open: (path) => o.open(path),
    openSource: (v) => {
      const to = sourceTarget(v)
      o.open(to.dir, to.highlight)
    },
    canStopSync: (v) => syncJobOf(v)?.state === "running",
    stopSync: (v) => {
      const job = syncJobOf(v)
      if (job) void store.act(job.id, "cancel")
    },
    syncSnapshot: (v): SyncSnapshot | undefined => {
      const d = store.detail()
      const id = v.g.sync?.id
      return d?.legacy.kind === "sync" &&
        id !== undefined &&
        d.legacy.snapshot.id === id
        ? d.legacy.snapshot
        : undefined
    },
  }
}
