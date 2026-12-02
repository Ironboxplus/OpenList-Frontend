// Whether the backend has the incremental media scan (POST
// /admin/media/scan/path, and downloads added to a library as they finish).
// The frontend ships before the backend, so a new page can talk to an old
// server for a while: the scan's controls show only when the server has it.
// The server has it when it has its setting, media_scan_on_download (an admin
// setting: only an admin can ask, and only an admin gets the controls).
import { createSignal } from "solid-js"
import { api } from "~/platform/api/client"
import { me } from "~/store/user"
import { UserMethods } from "~/types"

/**
 * "on": the server has the scan and adds downloads by itself; "off": it has
 * the scan, adding downloads is switched off; "none": an older server;
 * "unknown": not asked (not an admin) or not answered yet.
 */
export type ScanSupport = "unknown" | "none" | "off" | "on"

const [support, setSupport] = createSignal<ScanSupport>("unknown")
// it is the server that has it or not: asked once per page, by the first admin
let asked = false

const ask = async () => {
  const out = await api<{ value: string }>("get", "/admin/setting/get", {
    params: { key: "media_scan_on_download" },
  })
  if (out.ok) setSupport(out.data?.value === "true" ? "on" : "off")
  else if (out.error.category !== "network") setSupport("none")
  else asked = false // the server did not answer: ask again next time
}

/** What the server can do, as far as the signed-in user may know. */
export const mediaScanSupport = (): ScanSupport => {
  if (!UserMethods.is_admin(me())) return "unknown"
  if (!asked) {
    asked = true
    void ask()
  }
  return support()
}

/** "Scan this folder" can be offered. */
export const canScanFolders = () => {
  const s = mediaScanSupport()
  return s === "on" || s === "off"
}

/** Downloads into a library are added to it by themselves. */
export const scansDownloads = () => mediaScanSupport() === "on"
