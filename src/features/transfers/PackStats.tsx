// Packing / unpacking of a sync job (OP-sync internal/syncjob pack_types.go):
// the counters the backend sends, the stage while one runs, the share saved.
// The sync panel of the transfers page shows it (it was the old detail
// drawer's, kept when that drawer went).
import { For, type JSX, Show } from "solid-js"
import { useT } from "~/hooks"
import type { PackStats } from "~/platform/contracts/task"
import { cn } from "~/utils/cn"
import { formatBytes } from "./format"
import { packSavedPercent, packStage } from "./pack"

const Field = (props: { label: string; children: JSX.Element }) => (
  <div class="grid grid-cols-[7rem_1fr] gap-2 text-sm">
    <dt class="text-muted-foreground">{props.label}</dt>
    <dd class="min-w-0 break-all">{props.children}</dd>
  </div>
)

/** Counters of a packing job, shown when the backend sends them. */
const PACK_ROWS: {
  key: keyof PackStats
  label: string
  hideZero?: boolean
  warn?: boolean
}[] = [
  { key: "small_files", label: "pack_small_files" },
  { key: "packed_files", label: "pack_packed_files" },
  { key: "packs_written", label: "pack_packs_written" },
  { key: "packs", label: "pack_packs_written" },
  { key: "packs_total", label: "pack_packs_total" },
  { key: "compacted_packs", label: "pack_compacted", hideZero: true },
  { key: "loose_removed", label: "pack_loose_removed", hideZero: true },
  { key: "v1_migrated_dirs", label: "pack_v1_migrated", hideZero: true },
  { key: "dead_removed", label: "pack_dead", hideZero: true },
  { key: "conflicts", label: "pack_conflicts", hideZero: true, warn: true },
]

/** Packing / unpacking progress of a job that has either switched on. */
export const PackStatsBlock = (props: { stats: PackStats; stage?: string }) => {
  const t = useT()
  const saved = () => packSavedPercent(props.stats)
  const unpacking = () =>
    (props.stats.unpacked_files ?? 0) > 0 || props.stage === "unpacking"
  return (
    <div data-testid="pack-stats">
      <h4 class="mb-2 text-sm font-medium">
        {unpacking()
          ? t("transfers.detail.unpack")
          : t("transfers.detail.pack")}
        <Show when={packStage(props.stage)}>
          {(st) => (
            <span
              data-testid="pack-stage"
              class="ml-2 rounded-md bg-primary/15 px-2 py-0.5 text-xs font-normal text-primary"
            >
              {t(`transfers.detail.stage_${st()}`)}
            </span>
          )}
        </Show>
      </h4>
      <dl class="flex flex-col gap-1 text-sm">
        <Show
          when={!unpacking()}
          fallback={
            <>
              <Field label={t("transfers.detail.unpacked_files")}>
                {props.stats.unpacked_files ?? 0} (
                {formatBytes(props.stats.unpacked_bytes)})
              </Field>
              <Field label={t("transfers.detail.packs_fetched")}>
                {props.stats.packs_fetched ?? 0} /{" "}
                {props.stats.packs_ranged ?? 0}
              </Field>
            </>
          }
        >
          <For each={PACK_ROWS}>
            {(row) => (
              <Show
                when={
                  props.stats[row.key] !== undefined &&
                  (!row.hideZero || props.stats[row.key]! > 0)
                }
              >
                <Field label={t(`transfers.detail.${row.label}`)}>
                  <span
                    data-testid={`pack-${row.key}`}
                    class={cn(
                      row.warn &&
                        "font-medium text-amber-600 dark:text-amber-400",
                    )}
                  >
                    {props.stats[row.key]}
                  </span>
                </Field>
              </Show>
            )}
          </For>
          <Show when={props.stats.bytes_in !== undefined}>
            <Field label={t("transfers.detail.pack_bytes")}>
              {formatBytes(props.stats.bytes_in)} →{" "}
              {formatBytes(props.stats.bytes_out)}
              <Show when={saved() !== undefined}>
                <span data-testid="pack-ratio">
                  {" · "}
                  {t("transfers.detail.pack_saved", { percent: saved()! })}
                </span>
              </Show>
            </Field>
          </Show>
        </Show>
      </dl>
    </div>
  )
}
