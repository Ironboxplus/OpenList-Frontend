// The files of one drop or pick are one operation: one batch, one row on the
// transfers page, and (as tasks on the server) one group.
import { pathJoin } from "~/utils/path"
import type { LocalBatch } from "~/features/transfers/local-uploads"

const randomId = (): string => {
  const c = globalThis.crypto as Crypto | undefined
  // randomUUID needs a secure context; a plain-http server has none
  if (c && typeof c.randomUUID === "function") return c.randomUUID()
  const bytes = new Uint8Array(16)
  if (c?.getRandomValues) c.getRandomValues(bytes)
  else
    for (let i = 0; i < bytes.length; i++) bytes[i] = (Math.random() * 256) | 0
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")
}

/** Path of a picked or dropped file inside what was picked (its name for a lone file). */
const relOf = (f: File) => f.webkitRelativePath || f.name

/**
 * The batch of files added together into the folder `dir`. A folder picked or
 * dropped names the batch and is where it goes (`dir`/folder); loose files go
 * to `dir`, named by the first of them (and how many more).
 */
export const batchOf = (
  files: readonly File[],
  dir: string,
  id: string = randomId(),
): LocalBatch => {
  const tops = new Set(
    files.map((f) => {
      const p = relOf(f)
      const i = p.indexOf("/")
      return i > 0 ? p.slice(0, i) : ""
    }),
  )
  const [top] = [...tops]
  if (tops.size === 1 && top)
    return { id, name: top, target: pathJoin(dir, top) }
  const first = files[0]?.name ?? ""
  return {
    id,
    name: files.length > 1 ? `${first} +${files.length - 1}` : first,
    target: dir,
  }
}
