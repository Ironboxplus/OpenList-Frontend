// A sync job folded out: the files in flight, what the job counted, its errors.
// A sync has no per-file records to retry; its errors are listed with paths.
import { For, type JSX, Show } from "solid-js"
import { useT } from "~/hooks"
import type { SyncEvent, SyncSnapshot } from "~/platform/contracts/task"
import { formatBytes } from "../format"
import { basename, dirname } from "../paths"
import type { View } from "../sorting"
import { StateIcon } from "./bits"
import { fmtClock, fmtInt, fmtSpeed, pct, tk } from "./text"

const Count = (props: {
  label: string
  tone?: string
  children: JSX.Element
}) => (
  <div class="min-w-0">
    <dt class="text-xs text-muted-foreground">{props.label}</dt>
    <dd
      class={`text-sm font-medium tabular-nums ${props.tone ?? "text-foreground"}`}
    >
      {props.children}
    </dd>
  </div>
)

/** A sync job's errors, from its events. */
export const syncErrors = (snap: SyncSnapshot | undefined): SyncEvent[] =>
  (snap?.events ?? []).filter((e) => e.kind === "error")

/** Path and reason in full, wrapped (a touch screen has no hover). */
export const SyncErrorList = (props: {
  errors: SyncEvent[]
  class?: string
}) => (
  <ul
    class={`divide-y divide-[var(--card-edge)] rounded-lg border border-[var(--card-edge)] ${props.class ?? ""}`}
  >
    <For each={props.errors}>
      {(e) => (
        <li class="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-2">
          <StateIcon state="failed" class="mt-0.5" />
          <div class="min-w-0">
            <p class="break-all text-sm leading-5">{e.path}</p>
            <p
              class="break-words text-xs leading-4 text-destructive"
              data-testid="sync-error"
            >
              {e.error}
            </p>
          </div>
          <span class="text-xs tabular-nums text-muted-foreground">
            {fmtClock(Date.parse(e.time))}
          </span>
        </li>
      )}
    </For>
  </ul>
)

export const SyncPanel = (props: { v: View; snapshot?: SyncSnapshot }) => {
  const t = useT()
  // the job's full snapshot (with its events) once it was fetched
  const snap = () => props.snapshot ?? props.v.g.sync!
  const c = () => snap().counters ?? ({} as SyncSnapshot["counters"])
  const st = () => snap().stats ?? {}
  const pack = () => snap().pack_stats
  const errors = () => syncErrors(snap())
  const real = () => Math.max(0, (c().uploaded ?? 0) - (c().rapid_uploads ?? 0))
  return (
    <div
      class="grid gap-4 px-3.5 pb-4 pt-3 sm:px-4 lg:grid-cols-2"
      data-testid="sync-panel"
    >
      <section aria-label={tk(t, "sync.in_flight_label")}>
        <h4 class="text-[13px] font-medium text-foreground">
          {tk(t, "sync.in_flight", {
            n: fmtInt(st().transferring?.length ?? 0),
          })}
        </h4>
        <ul class="mt-2 divide-y divide-[var(--card-edge)] rounded-lg border border-[var(--card-edge)]">
          <For
            each={st().transferring ?? []}
            fallback={
              <li class="px-3 py-2 text-[13px] text-muted-foreground">
                {tk(t, "sync.none_in_flight")}
              </li>
            }
          >
            {(f) => (
              <li class="grid min-h-12 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 px-3 py-1.5">
                <StateIcon state="running" />
                <div class="min-w-0">
                  <div class="flex min-w-0 items-baseline justify-between gap-2">
                    <p class="truncate text-sm" title={f.name}>
                      {basename(f.name)}
                    </p>
                    <span class="shrink-0 text-[13px] tabular-nums">
                      {pct(f.percentage / 100)}
                    </span>
                  </div>
                  <div class="mini-bar mt-1">
                    <span style={{ width: pct(f.percentage / 100) }} />
                  </div>
                  <p class="mt-0.5 truncate text-xs tabular-nums text-muted-foreground">
                    {dirname(f.name)} · {formatBytes(f.bytes)} /{" "}
                    {formatBytes(f.size)} · {fmtSpeed(t, f.speed)}
                  </p>
                </div>
              </li>
            )}
          </For>
        </ul>
      </section>
      <section aria-label={tk(t, "sync.counts_label")}>
        <h4 class="text-[13px] font-medium text-foreground">
          {tk(t, "sync.this_run")}
        </h4>
        <dl class="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 rounded-lg border border-[var(--card-edge)] p-3 sm:grid-cols-3">
          <Count label={tk(t, "sync.rapid_full")}>
            {tk(t, "sync.n_size", {
              n: fmtInt(c().rapid_uploads ?? 0),
              size: formatBytes(c().rapid_bytes ?? 0),
            })}
          </Count>
          <Count label={tk(t, "sync.uploaded")}>
            {tk(t, "sync.n_size", {
              n: fmtInt(real()),
              size: formatBytes(c().uploaded_bytes ?? 0),
            })}
          </Count>
          <Count label={tk(t, "sync.matched")}>
            {tk(t, "sync.n", { n: fmtInt(c().match ?? 0) })}
          </Count>
          <Show when={pack()}>
            {(p) => (
              <>
                <Count label={tk(t, "sync.packed")}>
                  {tk(t, "sync.pack_value", {
                    n: fmtInt(p().packed_files ?? 0),
                    packs: fmtInt(p().packs_written ?? p().packs ?? 0),
                  })}
                </Count>
                <Count label={tk(t, "sync.pack_bytes")}>
                  {formatBytes(p().bytes_in ?? 0)} →{" "}
                  {formatBytes(p().bytes_out ?? 0)}
                </Count>
              </>
            )}
          </Show>
          <Count label={tk(t, "sync.checked")}>
            {fmtInt(st().checks ?? 0)} / {fmtInt(st().totalChecks ?? 0)}
          </Count>
          <Count
            label={tk(t, "sync.errors")}
            tone={(c().errors ?? 0) > 0 ? "text-destructive" : undefined}
          >
            {tk(t, "sync.n", { n: fmtInt(c().errors ?? 0) })}
          </Count>
        </dl>
      </section>
      <Show when={errors().length > 0}>
        <section aria-label={tk(t, "sync.errors")} class="lg:col-span-2">
          <h4 class="text-[13px] font-medium text-destructive">
            {tk(t, "sync.errors_title", { n: fmtInt(errors().length) })}
          </h4>
          <SyncErrorList errors={errors()} class="mt-2" />
        </section>
      </Show>
    </div>
  )
}
