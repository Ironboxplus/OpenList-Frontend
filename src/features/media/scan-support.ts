// Whether the backend has the incremental media scan (POST
// /admin/media/scan/path, and downloads added to a library as they finish).
// The frontend ships before the backend, so a new page can talk to an old
// server for a while: the scan's controls show only when the server has it.
// The server has it when it has its setting, media_scan_on_download (an admin
// setting: only an admin can ask, and only an admin gets the controls).
import { createSignal } from "solid-js"
import { api, legacyCode } from "~/platform/api/client"
import { onSessionEnd } from "~/store/session"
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
/** After an answer that settles nothing, not before this (ms since epoch). */
let askAgainAt = 0
/** How long a failure that may pass (a 401, a 500, no answer) holds the next ask. */
export const SCAN_SUPPORT_RETRY_MS = 30_000

/**
 * Only the server's own "no such setting" says it is an older server: OP
 * answers an unknown key with 400 (server/handles/setting.go GetSetting), and
 * a server without the route at all with 404. A 401 / 403 (the session
 * changed under the page), a 500 or no answer say nothing about what it can
 * do, so they are not taken as "none" for the life of the page (AUDIT
 * 2026-12-23 P1-5): it is asked again a while later.
 */
const ask = async () => {
  const out = await api<{ value: string }>("get", "/admin/setting/get", {
    params: { key: "media_scan_on_download" },
  })
  if (out.ok) {
    setSupport(out.data?.value === "true" ? "on" : "off")
    return
  }
  const code = legacyCode(out.error)
  if (code === 400 || code === 404) {
    setSupport("none")
    return
  }
  asked = false
  askAgainAt = Date.now() + SCAN_SUPPORT_RETRY_MS
}

/** What the server can do, as far as the signed-in user may know. */
export const mediaScanSupport = (): ScanSupport => {
  if (!UserMethods.is_admin(me())) return "unknown"
  if (!asked && Date.now() >= askAgainAt) {
    asked = true
    void ask()
  }
  return support()
}

/** Forget the answer: another user, or a test. */
export const resetScanSupport = () => {
  asked = false
  askAgainAt = 0
  setSupport("unknown")
}
onSessionEnd(resetScanSupport)

/** "Scan this folder" can be offered. */
export const canScanFolders = () => {
  const s = mediaScanSupport()
  return s === "on" || s === "off"
}

/** Downloads into a library are added to it by themselves. */
export const scansDownloads = () => mediaScanSupport() === "on"
