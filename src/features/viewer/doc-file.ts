// The file the document viewer or the small dialog shows, put into objStore
// for the previews (they read it there, as they did on the file page), and
// the folder's own objStore given back when it closes.
//
// P1-9: the folder's objStore was given back even when the address had moved
// to another folder meanwhile (its listing already in place), which then
// showed the first folder's object and related files; and a file that could
// not be read left the viewer waiting for it for ever.
import type { Obj } from "~/types"

export interface Shown {
  obj: Obj
  raw_url: string
  related: Obj[]
}

export interface DocFileDeps {
  /** objStore now, with the folder it lists. */
  read: () => Shown & { listed: string }
  write: (v: Shown) => void
  /** A file (not the folder) is in objStore. */
  setShown: (on: boolean) => void
  /** The folder's row of a file, shown while the file is fetched. */
  row: (path: string) => Obj | undefined
  fetch: (path: string) => Promise<{
    code: number
    message: string
    data: Obj & { raw_url: string; related?: Obj[] | null }
  }>
  /** The file at `path` is in objStore (undefined: none yet). */
  loaded: (path: string | undefined) => void
  /** The file at `path` could not be read. */
  failed: (path: string, message: string) => void
}

export const createDocFile = (deps: DocFileDeps) => {
  let saved: (Shown & { listed: string }) | undefined
  let seq = 0
  return async (path: string | undefined) => {
    const my = ++seq
    deps.loaded(undefined)
    if (!path) {
      if (saved) {
        // the folder's own, unless another folder is listed by now
        if (deps.read().listed === saved.listed) {
          const { listed: _listed, ...back } = saved
          deps.write(back)
        }
        saved = undefined
        deps.setShown(false)
      }
      return
    }
    if (!saved) {
      saved = JSON.parse(JSON.stringify(deps.read()))
      deps.setShown(true)
    }
    const row = deps.row(path)
    if (row) deps.write({ obj: { ...row }, raw_url: "", related: [] })
    let resp: Awaited<ReturnType<DocFileDeps["fetch"]>>
    try {
      resp = await deps.fetch(path)
    } catch (e) {
      if (my === seq)
        deps.failed(path, e instanceof Error ? e.message : String(e))
      return
    }
    if (my !== seq) return
    if (resp.code !== 200) {
      deps.failed(path, resp.message)
      return
    }
    deps.write({
      obj: resp.data,
      raw_url: resp.data.raw_url,
      related: resp.data.related ?? [],
    })
    deps.loaded(path)
  }
}
