// Where a work that a media scan added is shown: its place in the file browser
// (a work's folder shows its header card; a work that is one video is that
// video in its folder), and the editor there to correct it.
import type { MediaScanItem } from "~/platform/contracts/task"
import { me } from "~/store/user"
import { bus } from "~/utils/bus"
import { filesLinkFor } from "../files/tasks-for-path"
import { relativeTo } from "./adapt"

/** The work's path as the browser shows it, or undefined outside the user's base. */
const browserPath = (item: MediaScanItem) =>
  relativeTo(item.path, me()?.base_path)

const parent = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/"

/** The work can be shown to this user. */
export const canOpenScanItem = (item: MediaScanItem) =>
  browserPath(item) !== undefined

/** Go to the work in the file browser. */
export const openScanItem = (item: MediaScanItem) => {
  const p = browserPath(item)
  if (p === undefined) return
  bus.emit(
    "to",
    item.is_folder
      ? filesLinkFor({ dir: p })
      : filesLinkFor({ dir: parent(p), highlight: p.split("/").pop() }),
  )
}

/** Go to the work and open the editor on it, to set what it is. */
export const correctScanItem = (item: MediaScanItem) => {
  const p = browserPath(item)
  if (p === undefined) return
  openScanItem(item)
  void import("./state").then((m) => m.openMediaEditor(p))
}
