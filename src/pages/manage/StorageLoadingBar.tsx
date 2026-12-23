import { Badge } from "~/components/ui/badge"
import { Progress } from "~/components/ui/progress"
import {
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from "solid-js"
import { recordError } from "~/features/notifications/service"
import { useT } from "~/hooks"
import { endpointMissing } from "~/platform/api/classify"
import { me } from "~/store"
import {
  handleRespWithoutNotify,
  loadingSummary,
  r,
  type LoadingSnapshot,
} from "~/utils"
import {
  MAX_POLL_DELAY,
  healthy,
  pollDelay,
  pollFailed,
  pollSucceeded,
} from "./poll-health"
import { UserMethods, type Resp } from "~/types"
import { cn } from "~/utils/cn"

export const POLL_INTERVAL = 1500
export const MAX_POLL_INTERVAL = MAX_POLL_DELAY

/** The wait before the next poll, after `failures` failures in a row. */
export const nextPollDelay = (failures: number) =>
  pollDelay(POLL_INTERVAL, failures)

/**
 * Answers that asking again will not change: the endpoint is not there (an
 * older backend) or not for this user (403), or the session is over (401).
 */
const settled = (resp: unknown) => {
  if (endpointMissing(resp)) return true
  const code = (resp as { code?: unknown } | undefined)?.code
  return code === 401 || code === 403
}

/**
 * A thin, self-dismissing status bar that polls the backend storage loading
 * progress (/admin/storage/loading) and shows how many drivers have finished
 * initialising. It renders nothing once loading is complete, so an already-warm
 * instance shows no flicker. Admin-only endpoint, so mount it in the manage area.
 *
 * P1-18: it polled every 1.5s for good where the answer could never change: as
 * a user who is not an admin (the manage area is theirs too), and on an older
 * backend without the endpoint. It now asks only as an admin, stops on such an
 * answer, and waits longer after each failure in a row.
 */
export const StorageLoadingBar = () => {
  const t = useT()
  const [snap, setSnap] = createSignal<LoadingSnapshot>()
  const [health, setHealth] = createSignal(healthy)
  let timer: number | undefined
  let stopped = false
  // Storages already reported to the error center, so a poll reports each once.
  const reported = new Set<string>()

  const reportFailures = (data: LoadingSnapshot) => {
    for (const item of data.items ?? []) {
      if (item.state !== "failed" || reported.has(item.mount_path)) continue
      reported.add(item.mount_path)
      recordError({
        category: "driver",
        source: "storage.loading",
        message: t("storages.loading.item_failed", { path: item.mount_path }),
        detail: item.error,
        href: "/@manage/storages",
      })
    }
  }

  const poll = async () => {
    // Failures stay quiet (no toast): count them, and after a few in a row the
    // bar says its numbers are stale instead of pretending they are live.
    let failed = false
    try {
      const resp: Resp<LoadingSnapshot> = await r.get("/admin/storage/loading")
      if (settled(resp)) {
        // a 401 still takes the user to sign in, as any request does
        handleRespWithoutNotify(resp)
        stopped = true
        return
      }
      handleRespWithoutNotify(
        resp,
        (data) => {
          setSnap(data)
          reportFailures(data)
        },
        () => {
          failed = true
        },
      )
    } catch (e) {
      failed = true
      console.warn("storage loading poll failed", e)
    }
    if (failed) {
      setHealth(pollFailed(health()))
      console.warn(
        `storage loading poll failed (${health().failures} in a row)`,
      )
    } else {
      setHealth(pollSucceeded())
    }
    const s = snap()
    if (stopped || (s && loadingSummary(s).done)) return
    timer = window.setTimeout(poll, nextPollDelay(health().failures))
  }

  // once it is known to be an admin's page
  let started = false
  createEffect(() => {
    if (started || !UserMethods.is_admin(me())) return
    started = true
    void poll()
  })
  onCleanup(() => {
    stopped = true
    if (timer) clearTimeout(timer)
  })

  const summary = createMemo(() => {
    const s = snap()
    return s ? loadingSummary(s) : undefined
  })

  return (
    <Show when={summary() && !summary()!.done}>
      <div
        class={cn("w-full px-2 pb-2", health().stale && "opacity-60")}
        aria-busy={!health().stale}
      >
        <div class="mb-1 flex items-center justify-between gap-2 text-sm">
          <span class="text-muted-foreground">
            {t("storages.loading.title")}
          </span>
          <div class="flex items-center gap-2">
            <Show when={health().stale}>
              <Badge variant="warning" data-testid="loading-stale">
                {t("errors.status_stale")}
              </Badge>
            </Show>
            <span class="text-muted-foreground">
              {summary()!.settled}/{summary()!.total}
            </span>
            <Show when={summary()!.hasFailures}>
              <Badge variant="destructive">
                {summary()!.failed} {t("storages.loading.failed")}
              </Badge>
            </Show>
          </div>
        </div>
        <Progress
          value={summary()!.percent}
          class="gap-0"
          fillClass={summary()!.hasFailures ? "bg-warning" : undefined}
        />
      </div>
    </Show>
  )
}

export default StorageLoadingBar
