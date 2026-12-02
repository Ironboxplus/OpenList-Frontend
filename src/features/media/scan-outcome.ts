// What an incremental media scan came to, for the task card and the toasts
// (a finished download's files, or "Scan this folder"). Pure.
import {
  mediaScanPending,
  type MediaScanItem,
  type MediaScanJob,
} from "~/platform/contracts/task"

export type ScanOutcomeKind =
  "adding" | "added" | "unrecognized" | "nothing" | "failed"

export interface ScanOutcome {
  kind: ScanOutcomeKind
  /** The work to open (added) or to correct (unrecognized). */
  item?: MediaScanItem
  /** How many other works the scan added or changed. */
  more: number
  error?: string
}

export const scanOutcome = (job: MediaScanJob): ScanOutcome => {
  if (mediaScanPending(job)) return { kind: "adding", more: 0 }
  if (job.state === "failed")
    return { kind: "failed", more: 0, error: job.error ?? "" }
  const items = job.items ?? []
  if (items.length === 0) return { kind: "nothing", more: 0 }
  const unsure = items.find((i) => !i.recognized)
  return unsure
    ? { kind: "unrecognized", item: unsure, more: items.length - 1 }
    : { kind: "added", item: items[0], more: items.length - 1 }
}

type T = (key: string, params?: Record<string, string | number>) => string

/** The line that says it ("Added: 电影甲", "In the library, not recognized: …"). */
export const scanOutcomeText = (t: T, o: ScanOutcome): string => {
  switch (o.kind) {
    case "adding":
      return t("media.scan.adding")
    case "added":
      return o.more > 0
        ? t("media.scan.added_more", { title: o.item!.title, count: o.more })
        : t("media.scan.added", { title: o.item!.title })
    case "unrecognized":
      return t("media.scan.unrecognized", { title: o.item!.title })
    case "nothing":
      return t("media.scan.nothing_new")
    case "failed":
      return t("media.scan.failed", { error: o.error ?? "" })
  }
}
