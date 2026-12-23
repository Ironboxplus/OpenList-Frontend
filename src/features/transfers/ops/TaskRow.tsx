// One user operation = one row: what it is, where from and to, how far,
// what needs the user; its files fold out in place.
import {
  TbAlertTriangle,
  TbChevronDown,
  TbCircleCheck,
  TbDots,
  TbExternalLink,
  TbFolderSymlink,
  TbInfoCircle,
  TbListDetails,
  TbLoader2,
  TbPlayerStop,
  TbRefresh,
  TbTrash,
  TbWand,
} from "solid-icons/tb"
import type { IconTypes } from "solid-icons"
import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js"
import { Dynamic } from "solid-js/web"
import { Button } from "~/components/ui/button"
import { Fold } from "~/components/ui/collapsible"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { useT } from "~/hooks"
import type { SyncSnapshot } from "~/platform/contracts/task"
import { cn } from "~/utils/cn"
import type { View } from "../sorting"
import { packStage } from "../pack"
import { canStage } from "../staged"
import { relPath } from "../summary"
import { KindTile, Legend, Route, SegmentBar, StatusChip } from "./bits"
import { useOps } from "./context"
import { FilePanel } from "./FilePanel"
import { SyncPanel } from "./SyncPanel"
import {
  fileCountText,
  filesIn,
  fmtDuration,
  fmtInt,
  groupTitle,
  kindLabel,
  kindText,
  kindVerb,
  mediaText,
  pct,
  primaryAction,
  restartableStalled,
  retryableFailed,
  statsParts,
  tk,
  type PrimaryKey,
} from "./text"

const PRIMARY_ICON: Record<PrimaryKey, IconTypes> = {
  "retry-failed": TbRefresh,
  "retry-stalled": TbRefresh,
  correct: TbWand,
}

/** What the row's actions may touch: the files each one applies to. */
export const rowTargets = (v: View) => ({
  failed: retryableFailed(v.g),
  cancel: filesIn(v.g, "running", "queued").filter((f) =>
    canStage(f, "cancel"),
  ),
  removable:
    v.g.kind !== "sync" &&
    !v.s.active &&
    v.s.counts.running + v.s.counts.queued === 0,
})

/** The actions a row offers, in its own place on wide and narrow screens. */
const RowActions = (props: {
  v: View
  open: boolean
  stretch?: boolean
  class?: string
}) => {
  const t = useT()
  const ops = useOps()
  const v = () => props.v
  // "Correct" needs the media item's path (a user whose base path is not the
  // root may not reach it): without it the button would do nothing (P2-7)
  const primary = () => {
    const p = primaryAction(t, v())
    return p?.key === "correct" && !ops.canOpenMedia(v()) ? undefined : p
  }
  const many = () => v().g.kind === "sync" || v().s.total > 1
  const targets = () => rowTargets(v())
  const runPrimary = () => {
    const p = primary()
    if (!p) return
    if (p.key === "retry-failed") ops.retry(v(), targets().failed)
    else if (p.key === "retry-stalled")
      ops.retry(v(), restartableStalled(v().g), "stalled")
    else ops.correct(v())
  }
  const name = () => groupTitle(t, v().g)
  return (
    <div class={cn("flex items-center gap-1.5 sm:gap-2", props.class)}>
      <Show when={primary()}>
        {(p) => (
          <Button
            variant="outline"
            data-testid="row-primary"
            data-action={p().key}
            class={cn(
              "h-9 gap-1.5 whitespace-nowrap px-3",
              props.stretch && "min-w-0 flex-1 px-2.5",
              p().tone === "danger" &&
                "border-destructive/50 text-destructive hover:bg-destructive/10 hover:text-destructive",
              p().tone === "warning" &&
                "border-warning/60 text-warning hover:bg-warning/10 hover:text-warning",
            )}
            onClick={runPrimary}
          >
            <Dynamic
              component={PRIMARY_ICON[p().key]}
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            {props.stretch ? p().short : p().label}
          </Button>
        )}
      </Show>
      <Button
        variant={props.open ? "secondary" : "outline"}
        data-testid="row-expand"
        aria-expanded={many() ? props.open : undefined}
        class={cn(
          "h-9 gap-1.5 whitespace-nowrap px-3",
          props.stretch && "min-w-0 flex-1 px-2.5",
        )}
        onClick={() => (many() ? ops.toggle(v().id) : ops.detail(v().id))}
      >
        <Show
          when={many()}
          fallback={
            <>
              <TbInfoCircle class="size-4" aria-hidden="true" />
              {tk(t, "row.details")}
            </>
          }
        >
          <TbChevronDown
            class={cn(
              "size-4 transition-transform duration-[var(--motion-icon-swap)]",
              props.open && "rotate-180",
            )}
            aria-hidden="true"
          />
          {props.open
            ? tk(t, "row.collapse")
            : v().g.kind === "sync"
              ? tk(t, "row.expand_sync")
              : tk(t, "row.expand_files", { n: fmtInt(v().s.total) })}
        </Show>
      </Button>
      <DropdownMenu placement="bottom-end">
        <DropdownMenuTrigger
          as={Button}
          variant="ghost"
          size="icon"
          aria-label={tk(t, "row.more", { name: name() })}
          data-testid="row-menu"
          class="shrink-0"
        >
          <TbDots class="size-5" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent class="min-w-52">
          <DropdownMenuItem
            class="gap-2"
            data-testid="row-detail"
            onSelect={() => ops.detail(v().id)}
          >
            <TbListDetails class="size-4" aria-hidden="true" />
            {tk(t, "row.view_details")}
          </DropdownMenuItem>
          <Show when={v().g.target.path.startsWith("/")}>
            <DropdownMenuItem
              class="gap-2"
              onSelect={() => ops.open(v().g.target.path)}
            >
              <TbFolderSymlink class="size-4" aria-hidden="true" />
              {tk(t, "row.open_target")}
            </DropdownMenuItem>
          </Show>
          <Show when={!v().g.source.local && v().g.source.path.startsWith("/")}>
            <DropdownMenuItem
              class="gap-2"
              data-testid="row-open-source"
              onSelect={() => ops.openSource(v())}
            >
              <TbExternalLink class="size-4" aria-hidden="true" />
              {tk(t, "row.open_source")}
            </DropdownMenuItem>
          </Show>
          <Show
            when={
              targets().failed.length > 0 ||
              targets().cancel.length > 0 ||
              targets().removable ||
              ops.canStopSync(v())
            }
          >
            <DropdownMenuSeparator />
          </Show>
          <Show when={ops.canStopSync(v())}>
            <DropdownMenuItem
              class="gap-2"
              data-testid="row-stop-sync"
              onSelect={() => ops.stopSync(v())}
            >
              <TbPlayerStop class="size-4" aria-hidden="true" />
              {tk(t, "row.stop_sync")}
            </DropdownMenuItem>
          </Show>
          <Show when={targets().failed.length > 0}>
            <DropdownMenuItem
              class="gap-2"
              data-testid="row-retry-failed"
              onSelect={() => ops.retry(v(), targets().failed)}
            >
              <TbRefresh class="size-4" aria-hidden="true" />
              {tk(t, "row.retry_failed_files", {
                n: fmtInt(targets().failed.length),
              })}
            </DropdownMenuItem>
          </Show>
          <Show when={targets().cancel.length > 0}>
            <DropdownMenuItem
              class="gap-2"
              data-testid="row-cancel-rest"
              onSelect={() => ops.cancel(v(), targets().cancel)}
            >
              <TbPlayerStop class="size-4" aria-hidden="true" />
              {tk(t, "row.cancel_rest", { n: fmtInt(targets().cancel.length) })}
            </DropdownMenuItem>
          </Show>
          <Show when={targets().removable}>
            <DropdownMenuItem
              class="gap-2"
              data-testid="row-remove"
              onSelect={() => ops.removeGroup(v())}
            >
              <TbTrash class="size-4" aria-hidden="true" />
              {tk(t, "row.remove")}
            </DropdownMenuItem>
          </Show>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const SyncLine = (props: { v: View }) => {
  const t = useT()
  const snap = () => props.v.g.sync!
  const c = () => snap().counters ?? ({} as SyncSnapshot["counters"])
  const real = () => Math.max(0, (c().uploaded ?? 0) - (c().rapid_uploads ?? 0))
  const b = (n: number) => (
    <b class="font-medium tabular-nums text-foreground">{fmtInt(n)}</b>
  )
  // while small files are packed or unpacked, the line says so first
  const stage = () =>
    snap().state === "running" ? packStage(snap().stage) : undefined
  const ps = () => snap().pack_stats
  return (
    <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-muted-foreground">
      <Show when={stage()}>
        {(st) => (
          <span class="font-medium text-primary" data-testid="sync-stage">
            {st() === "packing"
              ? t("transfers.card.packing", {
                  files: ps()?.packed_files ?? 0,
                  packs: ps()?.packs_written ?? ps()?.packs ?? 0,
                })
              : t("transfers.card.unpacking", {
                  files: ps()?.unpacked_files ?? 0,
                })}
          </span>
        )}
      </Show>
      <Show when={!stage() && snap().pack_stats?.packed_files}>
        <span>
          {tk(t, "sync.packed")} {b(snap().pack_stats!.packed_files ?? 0)}{" "}
          {tk(t, "sync.packed_rest", {
            packs: fmtInt(
              snap().pack_stats!.packs_written ?? snap().pack_stats!.packs ?? 0,
            ),
          })}
        </span>
      </Show>
      <span>
        {tk(t, "sync.rapid")} {b(c().rapid_uploads ?? 0)}
      </span>
      <span>
        {tk(t, "sync.real")} {b(real())}
      </span>
      <span>
        {tk(t, "sync.match")} {b(c().match ?? 0)}
      </span>
      <Show when={(c().errors ?? 0) > 0}>
        <span class="text-destructive">
          <b class="font-medium tabular-nums">{fmtInt(c().errors ?? 0)}</b>{" "}
          {tk(t, "sync.errors_unit")}
        </span>
      </Show>
    </p>
  )
}

/** The kind's own line under the bar: the stuck file, the media library, the sync. */
const ExtraLine = (props: { v: View }) => {
  const t = useT()
  const ops = useOps()
  const v = () => props.v
  const s = () => v().s
  return (
    <Switch>
      <Match when={s().staleSince !== undefined && s().current}>
        {(cur) => (
          <p class="mt-2 flex min-w-0 items-start gap-1.5 text-[13px] leading-5 text-warning">
            <TbAlertTriangle
              class="mt-0.5 size-4 shrink-0"
              aria-hidden="true"
            />
            <span class="min-w-0">
              <span class="break-all font-medium">{relPath(v().g, cur())}</span>
              {tk(t, "row.stuck", {
                pct: pct((cur().progress.percent ?? 0) / 100),
                d: fmtDuration(t, ops.now() - s().staleSince!) ?? "",
              })}
            </span>
          </p>
        )}
      </Match>
      <Match when={s().media}>
        {(m) => (
          <p
            class={cn(
              "mt-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-5",
              m().kind === "unrecognized" || m().kind === "failed"
                ? "text-warning"
                : "text-muted-foreground",
            )}
            data-testid="task-media"
            data-state={m().kind}
            role="status"
          >
            <Switch
              fallback={
                <TbAlertTriangle class="size-4 shrink-0" aria-hidden="true" />
              }
            >
              <Match when={m().kind === "adding"}>
                <TbLoader2
                  class="size-4 shrink-0 animate-spin"
                  aria-hidden="true"
                />
              </Match>
              <Match when={m().kind === "added" || m().kind === "nothing"}>
                <TbCircleCheck
                  class="size-4 shrink-0"
                  style={{ color: "var(--bar-done)" }}
                  aria-hidden="true"
                />
              </Match>
            </Switch>
            <span class="min-w-0 break-all">{mediaText(t, s())}</span>
            <Show when={m().kind === "added" && ops.canOpenMedia(v())}>
              <Button
                variant="link"
                class="h-9 px-1"
                data-testid="task-media-open"
                onClick={() => ops.openMedia(v())}
              >
                {tk(t, "media.open")}
              </Button>
            </Show>
          </p>
        )}
      </Match>
      <Match when={v().g.kind === "sync" && v().g.sync}>
        <SyncLine v={v()} />
      </Match>
    </Switch>
  )
}

export const TaskRow = (props: { v: View; compact?: boolean }) => {
  const t = useT()
  const ops = useOps()
  const v = () => props.v
  const g = () => v().g
  const s = () => v().s
  const open = () => ops.isOpen(v().id)
  // Which sync job's events are fetched is the page's to say (it knows every
  // open row and the drawer); a row only remembers it was opened.
  const [opened, setOpened] = createSignal(false)
  createEffect(() => {
    if (open()) setOpened(true)
  })
  const stalled = () => s().staleSince !== undefined
  return (
    <article
      data-flip={v().id}
      data-testid="task-row"
      data-group={v().id}
      data-kind={g().kind}
      data-flash={ops.flashing(v().id) ? "" : undefined}
      aria-label={tk(t, "row.aria", {
        kind: kindLabel(t, g().kind),
        name: groupTitle(t, g()),
      })}
      class={cn(
        "rounded-xl border bg-background",
        stalled()
          ? "border-warning ring-2 ring-warning/35"
          : "border-[var(--card-edge)]",
        props.compact && "bg-transparent",
      )}
    >
      {/* phone: the tile sits beside the name and everything below spans the
          card; wider: the tile keeps its own column */}
      <div
        class={cn(
          "grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 sm:gap-x-4",
          props.compact ? "p-3 sm:px-4" : "p-3.5 sm:p-4",
        )}
      >
        <KindTile
          kind={g().kind}
          small={props.compact}
          class="sm:row-span-2 sm:mt-0.5"
        />
        <div class="flex min-h-10 min-w-0 items-center gap-3 sm:min-h-0 sm:items-start">
          <div class="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
            <h3
              class={cn(
                "min-w-0 max-w-full truncate font-semibold leading-6 text-foreground",
                props.compact ? "text-sm" : "text-[15px]",
              )}
              title={groupTitle(t, g())}
              data-testid="task-name"
            >
              {groupTitle(t, g())}
            </h3>
            <StatusChip s={s()} now={ops.now()} verb={kindVerb(t, g().kind)} />
          </div>
          <RowActions v={v()} open={open()} class="hidden shrink-0 sm:flex" />
        </div>
        <div class="col-span-2 mt-1.5 min-w-0 sm:col-span-1 sm:col-start-2 sm:mt-0.5">
          <div class="flex min-w-0 flex-col gap-0.5 text-[13px] leading-5 text-muted-foreground sm:flex-row sm:items-center sm:gap-2">
            <span class="shrink-0" data-testid="task-kind">
              {kindText(t, g())}
            </span>
            <span class="hidden shrink-0 sm:inline" aria-hidden="true">
              ·
            </span>
            <Route g={g()} class="min-w-0 flex-1" />
          </div>
          <div class={props.compact ? "mt-2" : "mt-3"}>
            <SegmentBar
              counts={s().counts}
              runPct={s().runPct}
              stalled={stalled()}
            />
          </div>
          <div class="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px] leading-5">
            <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
              <span
                class="whitespace-nowrap font-semibold tabular-nums text-foreground"
                data-testid="file-count"
              >
                {fileCountText(t, v())}
              </span>
              <Legend counts={s().counts} stalled={stalled()} />
            </div>
            <span
              class="flex flex-wrap gap-x-1.5 tabular-nums text-muted-foreground"
              data-testid="row-stats"
            >
              <For each={statsParts(t, v(), ops.now())}>
                {(part, i) => (
                  <span class="whitespace-nowrap">
                    {i() > 0 ? "· " : ""}
                    {part}
                  </span>
                )}
              </For>
            </span>
          </div>
          <Show when={!props.compact}>
            <ExtraLine v={v()} />
          </Show>
          <RowActions v={v()} open={open()} stretch class="mt-3 sm:hidden" />
        </div>
      </div>
      <Fold open={open()}>
        {/* mounted on first open, then kept so the fold can close over it */}
        <Show when={opened()}>
          <div class="border-t border-[var(--card-edge)]">
            <Show when={g().kind === "sync"} fallback={<FilePanel v={v()} />}>
              <SyncPanel v={v()} snapshot={ops.syncSnapshot(v())} />
            </Show>
          </div>
        </Show>
      </Fold>
    </article>
  )
}
