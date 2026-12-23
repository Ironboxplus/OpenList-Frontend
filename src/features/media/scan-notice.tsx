// Toasts of the incremental media scans ("Adding to the media library…",
// then "Added: 电影甲" with Open, or "not recognized" with Correct), and the
// "Scan this folder" action that starts one and follows it to its end.
import { toast, type ToastKind } from "~/components/ui/toast"
import { useT } from "~/hooks/useT"
import { mediaScanPending, type MediaScanJob } from "~/platform/contracts/task"
import { notify } from "~/utils/notify"
import { canOpenScanItem, correctScanItem, openScanItem } from "./scan-actions"
import {
  scanOutcome,
  scanOutcomeText,
  type ScanOutcomeKind,
} from "./scan-outcome"

const KIND: Record<ScanOutcomeKind, ToastKind> = {
  adding: "info",
  added: "success",
  unrecognized: "warning",
  nothing: "info",
  failed: "error",
}

/** The "Adding…" toast of each scan, taken away when its outcome is told. */
const addingToasts = new Map<string, number>()

/** Says what a media scan is doing, or what it came to. */
export const tellMediaScan = (job: MediaScanJob) => {
  const t = useT()
  const o = scanOutcome(job)
  const shown = addingToasts.get(job.id)
  if (o.kind === "adding") {
    if (shown !== undefined) return
  } else if (shown !== undefined) {
    toast.dismiss(shown)
    addingToasts.delete(job.id)
  }
  const item = o.item && canOpenScanItem(o.item) ? o.item : undefined
  const action =
    item && o.kind === "added"
      ? { label: t("media.scan.open"), onClick: () => openScanItem(item) }
      : item && o.kind === "unrecognized"
        ? {
            label: t("media.scan.correct"),
            onClick: () => correctScanItem(item),
          }
        : undefined
  const id = toast.show({
    kind: KIND[o.kind],
    title: <span data-media-scan-toast={o.kind}>{scanOutcomeText(t, o)}</span>,
    action,
    // the outcome stays a while: it carries the way to the work
    persistent: o.kind === "adding",
    duration: o.kind === "adding" ? undefined : 10000,
  })
  if (o.kind === "adding") addingToasts.set(job.id, id)
  else void forgetMediaOf(job)
}

/** The folders the scan changed show their works again. */
const forgetMediaOf = async (job: MediaScanJob) => {
  const [{ invalidateMedia }, { relativeTo }, { me }] = await Promise.all([
    import("./state"),
    import("./adapt"),
    import("~/store/user"),
  ])
  const p = relativeTo(job.path, me()?.base_path)
  if (p === undefined) return
  invalidateMedia(p)
  invalidateMedia(p.slice(0, p.lastIndexOf("/")) || "/")
}

/** Polls of a running scan: quick at first, then calmer for a long wait (a full scan ahead of it). */
const POLL_MS = 1500
const SLOW_POLL_MS = 10000
const SLOW_AFTER_MS = 60000
/** Consecutive failed polls after which the page stops asking (signed out, server gone). */
const POLL_FAILURES = 5

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * "Scan this folder" (admin): adds what is new in the folder to its video
 * library, says so at once, and says what came of it when the scan ends.
 */
export const scanThisFolder = async (path: string) => {
  const t = useT()
  const { startFolderScan, mediaScanJobs } = await import("./client")
  const out = await startFolderScan(path).catch((e: unknown) => ({
    ok: false as const,
    data: undefined,
    message: e instanceof Error ? e.message : String(e),
  }))
  if (!out.ok || !out.data) {
    notify.error(t("media.scan.failed", { error: out.message ?? "" }))
    return
  }
  let job = out.data
  tellMediaScan(job)
  const began = Date.now()
  let failures = 0
  try {
    while (mediaScanPending(job)) {
      await sleep(Date.now() - began > SLOW_AFTER_MS ? SLOW_POLL_MS : POLL_MS)
      // A poll that throws (offline, signed out) counts as one that failed:
      // the caller fires and forgets, so nothing may escape as a rejection.
      const jobs = await mediaScanJobs().catch(() => ({ ok: false as const }))
      if (!jobs.ok) {
        if (++failures >= POLL_FAILURES) return
        continue
      }
      failures = 0
      const next = (jobs.data?.jobs ?? []).find((j) => j.id === job.id)
      if (!next) return // the server has forgotten it (restarted)
      job = next
    }
    tellMediaScan(job)
  } finally {
    // Whichever way the page stopped following it (the polls kept failing,
    // the server forgot the job, a request threw), "Adding…" does not stay
    // on screen for good (AUDIT 2026-12-23 P1-5).
    if (mediaScanPending(job)) stopTellingMediaScan(job.id)
  }
}

/** Takes a scan's "Adding…" toast away without telling an outcome. */
export const stopTellingMediaScan = (jobId: string) => {
  const shown = addingToasts.get(jobId)
  if (shown === undefined) return
  toast.dismiss(shown)
  addingToasts.delete(jobId)
}
