// The small pieces every row, the drawer, the overview and the Task Center share.
import {
  TbAlertCircle,
  TbAlertTriangle,
  TbArrowRight,
  TbBan,
  TbCircleCheck,
  TbClock,
  TbCloud,
  TbCornerDownRight,
  TbDeviceDesktop,
  TbFolder,
  TbLink,
  TbPlayerPlay,
} from "solid-icons/tb"
import type { IconTypes } from "solid-icons"
import { For, Show } from "solid-js"
import { Dynamic } from "solid-js/web"
import { Badge } from "~/components/ui/badge"
import { useT } from "~/hooks"
import { cn } from "~/utils/cn"
import type { Group, Kind } from "../grouping"
import type { Counts, FileState, Summary } from "../summary"
import "../transfers.css"
import { KINDS } from "./kinds"
import { fmtDuration, fmtInt, sourceText, tk } from "./text"

/** The kind's icon on a tile of its identity colour. */
export const KindTile = (props: {
  kind: Kind
  small?: boolean
  class?: string
}) => {
  const k = () => KINDS[props.kind] ?? KINDS.other
  return (
    <div
      aria-hidden="true"
      data-kind={props.kind}
      class={cn(
        "grid shrink-0 place-items-center rounded-lg",
        props.small ? "size-8" : "size-10",
        props.class,
      )}
      style={{
        color: k().color,
        "background-color": `color-mix(in oklab, ${k().color} 15%, transparent)`,
      }}
    >
      <Dynamic component={k().icon} class={props.small ? "size-4" : "size-5"} />
    </div>
  )
}

const SEGMENTS: readonly FileState[] = [
  "done",
  "running",
  "failed",
  "canceled",
  "queued",
]

/**
 * One bar per operation, split by what its files are doing: done (green),
 * running (blue, its own progress drawn inside, a slow sheen), failed (red,
 * hatched), canceled (grey, hatched), waiting (the track). Widths follow the
 * file counts; a part that is not zero is never thinner than 6px.
 */
export const SegmentBar = (props: {
  counts: Counts
  runPct: number
  stalled?: boolean
  tall?: boolean
}) => {
  const t = useT()
  const total = () => SEGMENTS.reduce((s, k) => s + (props.counts[k] ?? 0), 0)
  const label = () => {
    const c = props.counts
    const parts = [
      tk(t, "seg.done", { n: c.done }),
      ...(["running", "failed", "canceled", "queued"] as const)
        .filter((k) => c[k] > 0)
        .map((k) => tk(t, `seg.${k}`, { n: c[k] })),
    ]
    return tk(t, "seg.label", {
      total: total(),
      parts: parts.join(tk(t, "list_sep")),
    })
  }
  return (
    <div
      role="img"
      aria-label={label()}
      data-testid="segbar"
      class={cn(
        "flex w-full gap-[2px] overflow-hidden rounded-full",
        props.tall ? "h-3" : "h-2",
      )}
    >
      <For each={SEGMENTS}>
        {(key) => (
          <span
            data-seg={key}
            class={cn(
              "seg",
              `seg-${key}`,
              key === "running" && props.stalled && "seg-stalled",
            )}
            style={{
              "flex-grow": props.counts[key] ?? 0,
              display: (props.counts[key] ?? 0) > 0 ? "block" : "none",
            }}
          >
            <Show when={key === "running"}>
              <span
                class="seg-fill"
                style={{ width: `${props.runPct ?? 0}%` }}
              />
            </Show>
          </span>
        )}
      </For>
      <Show when={total() === 0}>
        <span class="seg seg-queued" style={{ "flex-grow": 1 }} />
      </Show>
    </div>
  )
}

export type StateKey = FileState | "stalled"

export const STATE_META: Record<StateKey, { icon: IconTypes; color: string }> =
  {
    done: { icon: TbCircleCheck, color: "var(--bar-done)" },
    running: { icon: TbPlayerPlay, color: "var(--bar-run)" },
    failed: { icon: TbAlertCircle, color: "var(--bar-fail)" },
    queued: { icon: TbClock, color: "var(--muted-foreground)" },
    canceled: { icon: TbBan, color: "var(--muted-foreground)" },
    stalled: { icon: TbAlertTriangle, color: "var(--warning)" },
  }

export const StateIcon = (props: { state: StateKey; class?: string }) => {
  const m = () => STATE_META[props.state]
  return (
    <Dynamic
      component={m().icon}
      class={cn("size-4 shrink-0", props.class)}
      style={{ color: m().color }}
      aria-hidden="true"
    />
  )
}

/** "▶ 3 running · ! 3 failed · ◷ 24 queued": the colours of the bar, named. */
export const Legend = (props: {
  counts: Counts
  stalled?: boolean
  keys?: FileState[]
}) => {
  const t = useT()
  const keys = () =>
    (
      props.keys ?? (["running", "failed", "queued", "canceled"] as FileState[])
    ).filter((k) => (props.counts[k] ?? 0) > 0)
  return (
    <For each={keys()}>
      {(k) => {
        const stalled = () => k === "running" && !!props.stalled
        return (
          <span class="inline-flex items-center gap-1 whitespace-nowrap">
            <StateIcon state={stalled() ? "stalled" : k} />
            <span class="font-medium tabular-nums text-foreground">
              {fmtInt(props.counts[k])}
            </span>
            <span class="text-muted-foreground">
              {tk(t, `state.${stalled() ? "stalled" : k}`)}
            </span>
          </span>
        )
      }}
    </For>
  )
}

/**
 * A path that keeps its end: the last part (the folder or file name) is cut
 * last, the folders before it give way first. The full path is the tooltip.
 */
export const MidPath = (props: { path?: string; class?: string }) => {
  const parts = () => {
    const p = props.path ?? ""
    const i = p.lastIndexOf("/")
    return i <= 0 || i === p.length - 1
      ? ["", p]
      : [p.slice(0, i + 1), p.slice(i + 1)]
  }
  return (
    <span class={cn("flex min-w-0", props.class)} title={props.path}>
      <Show when={parts()[0]}>
        <span class="min-w-[1.5em] shrink-[1000] truncate">{parts()[0]}</span>
      </Show>
      <span class="min-w-0 truncate">{parts()[1]}</span>
    </span>
  )
}

/** where from → where to: one line when there is room, two on a phone */
export const Route = (props: { g: Group; class?: string }) => {
  const t = useT()
  const g = () => props.g
  const fromIcon = (): IconTypes =>
    g().source.local
      ? TbDeviceDesktop
      : /^(magnet:|https?:)/.test(g().source.path)
        ? TbLink
        : TbFolder
  return (
    <p
      class={cn(
        "flex min-w-0 flex-col text-[13px] leading-5 text-muted-foreground sm:flex-row sm:items-center sm:gap-1.5",
        props.class,
      )}
      data-testid="task-route"
    >
      <span class="flex min-w-0 items-center gap-1.5 sm:max-w-[48%] sm:shrink">
        <Dynamic
          component={fromIcon()}
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        <span class="sr-only">{tk(t, "route.from")}</span>
        <MidPath path={sourceText(t, g())} />
      </span>
      <TbArrowRight
        class="hidden size-4 shrink-0 text-foreground/60 sm:block"
        aria-hidden="true"
      />
      <span class="flex min-w-0 items-center gap-1.5 sm:flex-1">
        <TbCornerDownRight
          class="size-4 shrink-0 text-foreground/60 sm:hidden"
          aria-hidden="true"
        />
        <span class="sr-only">{tk(t, "route.to")}</span>
        <TbCloud class="size-4 shrink-0" aria-hidden="true" />
        <MidPath path={g().target.path} />
      </span>
    </p>
  )
}

/** The one-phrase state next to a task's name. */
export const StatusChip = (props: {
  s: Summary
  now: number
  verb: string
}) => {
  const t = useT()
  const view = (): {
    variant: "warning" | "info" | "danger" | "secondary" | "success"
    icon: IconTypes
    text: string
    state: string
  } => {
    const x = props.s
    if (x.staleSince !== undefined)
      return {
        variant: "warning",
        icon: TbAlertTriangle,
        text: tk(t, "chip.stalled", {
          d: fmtDuration(t, props.now - x.staleSince) ?? "",
        }),
        state: "stalled",
      }
    if (x.active)
      return {
        variant: "info",
        icon: TbPlayerPlay,
        text:
          x.mediaBusy && x.counts.running === 0
            ? tk(t, "chip.adding_media")
            : props.verb,
        state: "running",
      }
    if (x.counts.failed > 0)
      return {
        variant: "danger",
        icon: TbAlertCircle,
        text: tk(t, "chip.failed", { n: fmtInt(x.counts.failed) }),
        state: "failed",
      }
    if (x.media?.kind === "unrecognized")
      return {
        variant: "warning",
        icon: TbAlertTriangle,
        text: tk(t, "chip.media_correct"),
        state: "media",
      }
    if (x.counts.queued > 0)
      return {
        variant: "secondary",
        icon: TbClock,
        text: tk(t, "chip.queued"),
        state: "queued",
      }
    if (x.counts.canceled > 0)
      return {
        variant: "secondary",
        icon: TbBan,
        text: tk(
          t,
          x.counts.done > 0 ? "chip.canceled_partial" : "chip.canceled",
        ),
        state: "canceled",
      }
    return {
      variant: "success",
      icon: TbCircleCheck,
      text: tk(t, "chip.done"),
      state: "done",
    }
  }
  return (
    <Badge
      variant={view().variant}
      data-testid="task-state"
      data-state={view().state}
      class="h-6 shrink-0 gap-1 whitespace-nowrap px-2 font-medium"
    >
      <Dynamic component={view().icon} class="size-3.5" aria-hidden="true" />
      {view().text}
    </Badge>
  )
}
