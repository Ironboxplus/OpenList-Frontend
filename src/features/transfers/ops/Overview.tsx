// The line above the list: how much is moving right now, how fast, and what
// waits for the user. Failed files and stalled tasks are buttons: they narrow
// the list to the operations concerned.
import {
  TbAlertCircle,
  TbAlertTriangle,
  TbChevronRight,
  TbClock,
  TbGauge,
  TbPlayerPlay,
} from "solid-icons/tb"
import type { IconTypes } from "solid-icons"
import { type JSX, Show } from "solid-js"
import { Dynamic } from "solid-js/web"
import { useT } from "~/hooks"
import { cn } from "~/utils/cn"
import { formatBytes } from "../format"
import type { View } from "../sorting"
import { fmtDuration, fmtInt, tk } from "./text"

export type Focus = "failed" | "stalled"

export interface Totals {
  activeTasks: number
  runningFiles: number
  /** Bytes per second summed over the tasks whose speed is known. */
  speed: number
  speedKnown: boolean
  /** The longest time any moving task still needs. */
  etaMs?: number
  failedFiles: number
  failedTasks: number
  queuedFiles: number
  queuedTasks: number
  stalledTasks: number
}

export const totalsOf = (views: readonly View[]): Totals => {
  const t: Totals = {
    activeTasks: 0,
    runningFiles: 0,
    speed: 0,
    speedKnown: false,
    etaMs: undefined,
    failedFiles: 0,
    failedTasks: 0,
    queuedFiles: 0,
    queuedTasks: 0,
    stalledTasks: 0,
  }
  for (const { s } of views) {
    if (s.active) t.activeTasks++
    t.runningFiles += s.counts.running
    if (s.speed !== undefined) {
      t.speed += s.speed
      t.speedKnown = true
    }
    if (s.etaMs !== undefined && s.staleSince === undefined)
      t.etaMs = Math.max(t.etaMs ?? 0, s.etaMs)
    if (s.counts.failed > 0) {
      t.failedFiles += s.counts.failed
      t.failedTasks++
    }
    if (s.counts.queued > 0) {
      t.queuedFiles += s.counts.queued
      t.queuedTasks++
    }
    if (s.staleSince !== undefined) t.stalledTasks++
  }
  return t
}

const Stat = (props: {
  icon: IconTypes
  iconColor: string
  label: string
  value: string
  unit: string
  sub: string
  muted?: boolean
  onClick?: () => void
  pressed?: boolean
  disabled?: boolean
  testid?: string
}) => {
  const t = useT()
  const inner = (): JSX.Element => (
    <>
      <span class="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Dynamic
          component={props.icon}
          class="size-4 shrink-0"
          style={{ color: props.iconColor }}
          aria-hidden="true"
        />
        {props.label}
        <Show when={props.onClick && !props.disabled}>
          <span class="ml-auto inline-flex items-center text-primary">
            {props.pressed
              ? tk(t, "overview.filtered")
              : tk(t, "overview.only")}
            <TbChevronRight class="size-3.5" aria-hidden="true" />
          </span>
        </Show>
      </span>
      <span class="mt-0.5 flex items-baseline gap-1 whitespace-nowrap">
        <span
          class={cn(
            "text-xl font-semibold tabular-nums leading-7",
            props.muted ? "text-muted-foreground" : "text-foreground",
          )}
        >
          {props.value}
        </span>
        <span class="text-[13px] text-muted-foreground">{props.unit}</span>
      </span>
      <span class="text-xs leading-4 text-muted-foreground">{props.sub}</span>
    </>
  )
  return (
    <Show
      when={props.onClick}
      fallback={
        <div class="flex min-w-0 flex-col px-3 py-2" data-testid={props.testid}>
          {inner()}
        </div>
      }
    >
      <button
        type="button"
        aria-pressed={!!props.pressed}
        data-testid={props.testid}
        disabled={props.disabled}
        class={cn(
          "flex min-h-9 min-w-0 flex-col rounded-lg bg-transparent px-3 py-2 text-left outline-none! transition-colors focus-visible:ring-[1.5px] focus-visible:ring-ring",
          "hover:bg-accent disabled:pointer-events-none",
          props.pressed && "bg-primary/10 ring-1 ring-primary/40",
        )}
        onClick={() => props.onClick?.()}
      >
        {inner()}
      </button>
    </Show>
  )
}

export const Overview = (props: {
  totals: Totals
  focus?: Focus
  onFocus: (f: Focus | undefined) => void
}) => {
  const t = useT()
  const x = () => props.totals
  // "1.5 MiB" → value "1.5", unit "MiB/s"
  const speed = () => formatBytes(x().speed).split(" ")
  return (
    <div
      data-testid="overview"
      class="grid grid-cols-2 gap-1 rounded-xl border border-[var(--card-edge)] bg-background p-1.5 sm:grid-cols-3 lg:grid-cols-5"
    >
      <Stat
        icon={TbPlayerPlay}
        iconColor="var(--bar-run)"
        label={tk(t, "overview.active")}
        value={fmtInt(x().activeTasks)}
        unit={tk(t, "overview.unit_tasks")}
        sub={tk(t, "overview.running_files", { n: fmtInt(x().runningFiles) })}
        testid="overview-active"
      />
      <Stat
        icon={TbGauge}
        iconColor="var(--bar-run)"
        label={tk(t, "overview.speed")}
        value={x().speedKnown ? speed()[0] : "—"}
        unit={
          x().speedKnown ? `${speed()[1] ?? ""}/s` : tk(t, "overview.measuring")
        }
        sub={
          x().etaMs !== undefined
            ? tk(t, "overview.eta", { d: fmtDuration(t, x().etaMs) ?? "" })
            : tk(t, "overview.idle")
        }
        testid="overview-speed"
      />
      <Stat
        icon={TbAlertCircle}
        iconColor="var(--bar-fail)"
        label={tk(t, "overview.failed")}
        value={fmtInt(x().failedFiles)}
        unit={tk(t, "overview.unit_n")}
        muted={x().failedFiles === 0}
        sub={
          x().failedFiles > 0
            ? tk(t, "overview.in_tasks", { n: fmtInt(x().failedTasks) })
            : tk(t, "overview.none_failed")
        }
        onClick={() =>
          props.onFocus(props.focus === "failed" ? undefined : "failed")
        }
        pressed={props.focus === "failed"}
        disabled={x().failedFiles === 0 && props.focus !== "failed"}
        testid="focus-failed"
      />
      <Stat
        icon={TbClock}
        iconColor="var(--muted-foreground)"
        label={tk(t, "overview.queued")}
        value={fmtInt(x().queuedFiles)}
        unit={tk(t, "overview.unit_files")}
        muted={x().queuedFiles === 0}
        sub={tk(t, "overview.in_tasks", { n: fmtInt(x().queuedTasks) })}
        testid="overview-queued"
      />
      <Stat
        icon={TbAlertTriangle}
        iconColor="var(--warning)"
        label={tk(t, "overview.stalled")}
        value={fmtInt(x().stalledTasks)}
        unit={tk(t, "overview.unit_tasks")}
        muted={x().stalledTasks === 0}
        sub={
          x().stalledTasks > 0
            ? tk(t, "overview.stalled_sub")
            : tk(t, "overview.moving")
        }
        onClick={() =>
          props.onFocus(props.focus === "stalled" ? undefined : "stalled")
        }
        pressed={props.focus === "stalled"}
        disabled={x().stalledTasks === 0 && props.focus !== "stalled"}
        testid="focus-stalled"
      />
    </div>
  )
}
