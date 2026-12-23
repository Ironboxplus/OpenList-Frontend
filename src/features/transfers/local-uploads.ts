// The in-browser uploads of this tab as a task source. The upload panel on the
// home page writes here and the transfers store reads from here, so a file
// being uploaded is one record whichever view shows it. Uploads that run in
// the browser cannot outlive the page, so nothing is persisted.
import { createRoot } from "solid-js"
import { createStore, produce } from "solid-js/store"

export type UploadStatus =
  | "pending"
  | "hashing"
  | "uploading"
  | "backending"
  | "success"
  | "error"
  | "canceled"

/** What the upload methods report about one file (`SetUpload` writes these keys). */
export interface UploadFileProps {
  name: string
  /** Path of the file inside the picked folder, or its name. */
  path: string
  size: number
  progress: number
  speed: number
  status: UploadStatus
  msg?: string
}

/**
 * The files of one drop or pick: one operation to the user. `target` is the
 * server folder it goes to (the browser knows only the local folder's name).
 */
export interface LocalBatch {
  id: string
  name: string
  target: string
}

export interface LocalUpload extends UploadFileProps {
  id: string
  /** Full path the file is uploaded to. */
  target: string
  /** ms since epoch */
  createdAt: number
  /** When it was last handed to the network (undefined while it waits its turn). */
  startedAt?: number
  endedAt?: number
  /** Whether the record can start over (the File handle is still held). */
  retryable: boolean
  batchId?: string
  batchName?: string
  batchTarget?: string
}

export const isFinishedUpload = (status: UploadStatus): boolean =>
  status === "success" || status === "error" || status === "canceled"

/** A file that may still be stopped: waiting or on its way. */
export const isLiveUpload = (status: UploadStatus): boolean =>
  !isFinishedUpload(status)

export const createLocalUploads = (now: () => number = Date.now) =>
  createRoot(() => {
    const [state, setState] = createStore<{ items: LocalUpload[] }>({
      items: [],
    })
    const restarts = new Map<string, () => void>()
    // one per file being sent; Cancel aborts it
    const controllers = new Map<string, AbortController>()
    let seq = 0

    const patch = (id: string, fn: (u: LocalUpload) => void) =>
      setState(
        "items",
        produce((items) => {
          const u = items.find((x) => x.id === id)
          if (u) fn(u)
        }),
      )
    const find = (id: string) => state.items.find((x) => x.id === id)

    return {
      list: (): readonly LocalUpload[] => state.items,

      /**
       * Register a file about to upload and return its id. `restart` runs the
       * upload of that file again; without it the record has no retry.
       */
      add: (
        file: UploadFileProps,
        target: string,
        restart?: (id: string) => void,
        batch?: LocalBatch,
      ): string => {
        const id = `${now().toString(36)}-${++seq}`
        if (restart) restarts.set(id, () => restart(id))
        setState("items", (items) => [
          ...items,
          {
            ...file,
            id,
            target,
            createdAt: now(),
            retryable: !!restart,
            ...(batch
              ? {
                  batchId: batch.id,
                  batchName: batch.name,
                  batchTarget: batch.target,
                }
              : {}),
          },
        ])
        return id
      },

      /**
       * The file is about to be sent: the signal that stops it. Undefined
       * when the file was canceled while it waited its turn, and must not
       * start.
       */
      begin: (id: string): AbortSignal | undefined => {
        const u = find(id)
        if (!u || u.status === "canceled") return undefined
        controllers.get(id)?.abort()
        const ctl = new AbortController()
        controllers.set(id, ctl)
        patch(id, (x) => {
          x.startedAt = now()
        })
        return ctl.signal
      },

      /** Write one reported value; reaching a final status stamps the end time. */
      update: <K extends keyof UploadFileProps>(
        id: string,
        key: K,
        value: UploadFileProps[K],
      ) =>
        patch(id, (u) => {
          // a canceled file stays canceled whatever its request still reports
          // (only `restart` starts it over)
          if (u.status === "canceled") return
          ;(u as UploadFileProps)[key] = value
          if (key === "status") {
            const done = isFinishedUpload(value as UploadStatus)
            u.endedAt = done ? now() : undefined
            if (done) controllers.delete(id)
          }
        }),

      /**
       * Stop files: one waiting its turn does not start, one on its way is
       * aborted. What already arrived stays where it went.
       */
      cancel: (ids: readonly string[]): number => {
        let n = 0
        for (const id of ids) {
          const u = find(id)
          if (!u || !isLiveUpload(u.status)) continue
          n++
          patch(id, (x) => {
            x.status = "canceled"
            x.speed = 0
            x.msg = ""
            x.endedAt = now()
          })
          controllers.get(id)?.abort()
          controllers.delete(id)
        }
        return n
      },

      /**
       * Start an upload over (a failed, canceled or stuck one). False when
       * the record cannot retry.
       */
      restart: (id: string): boolean => {
        const run = restarts.get(id)
        if (!run) return false
        // a stuck upload is started over: its request stops first
        controllers.get(id)?.abort()
        controllers.delete(id)
        patch(id, (u) => {
          u.msg = ""
          u.progress = 0
          u.speed = 0
          u.status = "pending"
          u.startedAt = undefined
          u.endedAt = undefined
        })
        run()
        return true
      },

      remove: (ids: readonly string[]) => {
        const drop = new Set(ids)
        for (const id of ids) {
          restarts.delete(id)
          controllers.get(id)?.abort()
          controllers.delete(id)
        }
        setState("items", (items) => items.filter((u) => !drop.has(u.id)))
      },

      /** Drop the records whose upload ended with one of `statuses`. */
      clearFinished: (statuses: readonly UploadStatus[]) => {
        const gone = state.items
          .filter((u) => statuses.includes(u.status))
          .map((u) => u.id)
        for (const id of gone) restarts.delete(id)
        setState("items", (items) => items.filter((u) => !gone.includes(u.id)))
      },
    }
  })

export type LocalUploads = ReturnType<typeof createLocalUploads>

/** The one source of this tab, shared by the home upload panel and the store. */
export const localUploads = createLocalUploads()
