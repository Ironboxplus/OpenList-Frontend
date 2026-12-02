import { TbBooks, TbLoader2 } from "solid-icons/tb"
import { Show } from "solid-js"
import { focusRing } from "~/components/ui/focus"
import { useT } from "~/hooks"
import type { MediaScanJob } from "~/platform/contracts/task"
import { cn } from "~/utils/cn"
import {
  canOpenScanItem,
  correctScanItem,
  openScanItem,
} from "../media/scan-actions"
import { scanOutcome, scanOutcomeText } from "../media/scan-outcome"

const linkButton = cn(
  focusRing,
  "shrink-0 rounded-md px-2 py-0.5 font-medium text-primary hover:bg-accent",
)

/**
 * The line of a finished download whose files landed in a video library:
 * "Adding to the media library…", then what came of it, with the way to the
 * work (Open) or to its editor (Correct).
 */
export const MediaScanLine = (props: { job: MediaScanJob }) => {
  const t = useT()
  const o = () => scanOutcome(props.job)
  const item = () => {
    const i = o().item
    return i && canOpenScanItem(i) ? i : undefined
  }
  return (
    <div
      data-testid="task-media"
      data-state={o().kind}
      role="status"
      class={cn(
        "flex items-center gap-2 text-xs",
        o().kind === "failed" ? "text-destructive" : "text-muted-foreground",
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <Show
        when={o().kind === "adding"}
        fallback={<TbBooks class="size-4 shrink-0" />}
      >
        <TbLoader2 class="size-4 shrink-0 animate-spin" />
      </Show>
      <span class="min-w-0 flex-1 truncate" title={scanOutcomeText(t, o())}>
        {scanOutcomeText(t, o())}
      </span>
      <Show when={o().kind === "added" && item()}>
        {(i) => (
          <button
            type="button"
            data-testid="task-media-open"
            class={linkButton}
            onClick={() => openScanItem(i())}
          >
            {t("media.scan.open")}
          </button>
        )}
      </Show>
      <Show when={o().kind === "unrecognized" && item()}>
        {(i) => (
          <button
            type="button"
            data-testid="task-media-correct"
            class={linkButton}
            onClick={() => correctScanItem(i())}
          >
            {t("media.scan.correct")}
          </button>
        )}
      </Show>
    </div>
  )
}
