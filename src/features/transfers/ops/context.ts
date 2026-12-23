// What the rows, the drawer and the toolbar may ask the page to do (the
// Transfers page and the Task Center each provide it), and a media query as a
// signal.
import { createContext, useContext, type Accessor } from "solid-js"
import type { SyncSnapshot, UnifiedTask } from "~/platform/contracts/task"
import type { View } from "../sorting"

export interface Ops {
  now: Accessor<number>
  isOpen: (id: string) => boolean
  toggle: (id: string) => void
  detail: (id: string) => void
  flashing: (id: string) => boolean
  retry: (v: View, files: UnifiedTask[], why?: "stalled") => void
  cancel: (v: View, files: UnifiedTask[]) => void
  clear: (v: View, files: UnifiedTask[]) => void
  removeGroup: (v: View) => void
  correct: (v: View) => void
  /** The media item the row's scan added can be opened (it has a path). */
  canOpenMedia: (v: View) => boolean
  openMedia: (v: View) => void
  /** A running sync job can be stopped (not staged: the sync API has no undo). */
  canStopSync: (v: View) => boolean
  stopSync: (v: View) => void
  open: (path: string) => void
  /** The full snapshot (with its events) of a sync job, once fetched. */
  syncSnapshot: (v: View) => SyncSnapshot | undefined
  /** A sync job's row was opened: fetch its events. */
  watchSync: (v: View) => void
}

export const OpsContext = createContext<Ops>()

export const useOps = (): Ops => {
  const ops = useContext(OpsContext)
  if (!ops) throw new Error("transfers rows need an OpsContext")
  return ops
}

export { createMediaQuery } from "~/utils/media-query"
