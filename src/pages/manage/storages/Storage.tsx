import { Show } from "solid-js"
import { Progress } from "~/components/ui/progress"
import { StatusBadge, type StatusTone } from "~/components/ui/status-badge"
import { useT } from "~/hooks"
import { MountDetails, Storage } from "~/types"
import { plainText } from "~/utils/str"
import { nearlyFull, toReadableUsage, usedPercentage } from "~/utils"

/** States the backend names (any other status is the failure text). */
const KNOWN_STATUS = {
  work: "success",
  disabled: "neutral",
  // being loaded again (a config change, a reconnect): neither broken nor off
  reloading: "info",
} as const satisfies Record<string, StatusTone>

const isKnown = (s: string): s is keyof typeof KNOWN_STATUS =>
  Object.prototype.hasOwnProperty.call(KNOWN_STATUS, s)

/** "work" is healthy, "disabled" is off, "reloading" is on its way back; anything else is the failure text. */
export const StorageStatus = (props: { storage: Storage }) => {
  const t = useT()
  return (
    <Show
      when={isKnown(props.storage.status) && props.storage.status}
      fallback={
        <StatusBadge
          tone="error"
          label={t("common.error")}
          detail={plainText(props.storage.status)}
        />
      }
    >
      {(status) => (
        <StatusBadge
          tone={KNOWN_STATUS[status() as keyof typeof KNOWN_STATUS]}
          label={t(
            `storages.table_fields.status.${status()}`,
            undefined,
            status(),
          )}
        />
      )}
    </Show>
  )
}

/** Used / total space with a bar that turns red when the disk is nearly full. */
export const StorageUsage = (props: { details: MountDetails | undefined }) => (
  <Show when={props.details}>
    {(details) => (
      <div class="flex min-w-32 flex-col gap-1">
        <Progress
          value={usedPercentage(details())}
          class="gap-0"
          fillClass={nearlyFull(details()) ? "bg-destructive" : undefined}
        />
        <span class="text-xs text-muted-foreground">
          {toReadableUsage(details())}
        </span>
      </div>
    )}
  </Show>
)
