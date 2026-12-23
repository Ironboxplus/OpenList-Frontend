// Everything about one operation, without leaving the list: the bar large,
// both ends of the route, why files failed (grouped by reason), the stuck
// file, a sync job's errors, the media library, the timeline, and (only when
// the batch was guessed by time) a note that it was merged.
import {
  TbAlertTriangle,
  TbArrowDown,
  TbFolderSymlink,
  TbPlayerStop,
  TbRefresh,
  TbTrash,
  TbWand,
  TbX,
} from "solid-icons/tb"
import * as DialogPrimitive from "@kobalte/core/dialog"
import { For, type JSX, Show } from "solid-js"
import { Button } from "~/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { useT } from "~/hooks"
import type { SyncSnapshot, UnifiedTask } from "~/platform/contracts/task"
import { cn } from "~/utils/cn"
import { formatBytes } from "../format"
import type { Group } from "../grouping"
import type { View } from "../sorting"
import { relPath } from "../summary"
import { KindTile, Legend, SegmentBar, StatusChip } from "./bits"
import { useOps } from "./context"
import { SyncErrorList, syncErrors } from "./SyncPanel"
import { rowTargets } from "./TaskRow"
import {
  fileCountText,
  filesIn,
  fmtAgo,
  fmtClock,
  fmtDuration,
  fmtInt,
  groupingNote,
  groupTitle,
  kindText,
  kindVerb,
  mediaText,
  pct,
  restartableStalled,
  statsText,
  tk,
  type T,
} from "./text"
import { canRetry } from "../staged"

const Section = (props: { title: string; children: JSX.Element }) => (
  <section class="border-t border-[var(--card-edge)] pt-4">
    <h3 class="mb-2 text-sm font-semibold text-foreground">{props.title}</h3>
    {props.children}
  </section>
)

const Place = (props: {
  label: string
  path?: string
  onOpen?: () => void
  testid: string
}) => {
  const t = useT()
  return (
    <div class="flex items-start gap-3" data-testid={props.testid}>
      <div class="min-w-0 flex-1">
        <p class="text-xs text-muted-foreground">{props.label}</p>
        <p class="break-all text-sm leading-5 text-foreground">{props.path}</p>
      </div>
      <Show when={props.onOpen}>
        <Button
          variant="outline"
          class="h-9 shrink-0 gap-1.5 px-3"
          onClick={() => props.onOpen?.()}
        >
          <TbFolderSymlink class="size-4" aria-hidden="true" />
          {tk(t, "detail.open")}
        </Button>
      </Show>
    </div>
  )
}

const sourceLabel = (t: T, g: Group) => {
  if (g.via === "batch") return tk(t, "detail.source_this")
  if (g.source.local) return tk(t, "detail.source_uploader")
  if (/^(magnet:|https?:)/.test(g.source.path))
    return tk(t, "detail.source_link")
  return tk(t, "detail.source")
}

const Body = (props: { v: View; snapshot?: SyncSnapshot }) => {
  const t = useT()
  const ops = useOps()
  const v = () => props.v
  const g = () => v().g
  const s = () => v().s
  const sync = () => props.snapshot ?? g().sync
  const reasons = () => {
    const m = new Map<string, UnifiedTask[]>()
    for (const f of filesIn(g(), "failed")) {
      const k = f.error?.message || tk(t, "detail.unknown_reason")
      m.set(k, [...(m.get(k) ?? []), f])
    }
    return [...m].sort((a, b) => b[1].length - a[1].length)
  }
  const targets = () => rowTargets(v())
  const stalledText = () => s().staleSince !== undefined
  const at = (ms: number) =>
    tk(t, "detail.at", {
      clock: fmtClock(ms),
      ago: fmtAgo(t, ms, ops.now()).text,
    })
  return (
    <div class="flex flex-col gap-4">
      <div>
        <SegmentBar
          counts={s().counts}
          runPct={s().runPct}
          stalled={stalledText()}
          tall
        />
        <div class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]">
          <span class="font-semibold tabular-nums">
            {fileCountText(t, v())}
          </span>
          <Legend counts={s().counts} stalled={stalledText()} />
        </div>
        <p class="mt-1 text-[13px] tabular-nums text-muted-foreground">
          {statsText(t, v(), ops.now())}
        </p>
      </div>

      <Section title={tk(t, "detail.route")}>
        <div class="flex flex-col gap-1">
          <Place
            testid="detail-source"
            label={sourceLabel(t, g())}
            path={g().source.path || "—"}
            onOpen={
              g().source.path.startsWith("/") && !g().source.local
                ? () => ops.openSource(v())
                : undefined
            }
          />
          <TbArrowDown
            class="ml-1 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Place
            testid="detail-target"
            label={tk(t, "detail.target")}
            path={g().target.path || "—"}
            onOpen={
              g().target.path.startsWith("/")
                ? () => ops.open(g().target.path)
                : undefined
            }
          />
        </div>
      </Section>

      <Show when={s().staleSince !== undefined && s().current}>
        {(cur) => (
          <Section title={tk(t, "detail.stuck")}>
            <div class="rounded-lg border border-warning/60 bg-warning/10 p-3 text-[13px] leading-5">
              <p class="flex items-start gap-1.5 text-warning">
                <TbAlertTriangle
                  class="mt-0.5 size-4 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  <b class="break-all font-medium">{relPath(g(), cur())}</b>
                  {tk(t, "detail.stuck_text", {
                    pct: pct((cur().progress.percent ?? 0) / 100),
                    d: fmtDuration(t, ops.now() - s().staleSince!) ?? "",
                  })}
                </span>
              </p>
              <p class="mt-1 text-muted-foreground">
                {tk(t, "detail.stuck_hint")}
              </p>
              <Show when={restartableStalled(g()).length > 0}>
                <Button
                  variant="outline"
                  class="mt-2 h-9 gap-1.5 border-warning/60 px-3 text-warning hover:bg-warning/10 hover:text-warning"
                  onClick={() =>
                    ops.retry(v(), restartableStalled(g()), "stalled")
                  }
                >
                  <TbRefresh class="size-4" aria-hidden="true" />
                  {tk(t, "detail.restart_file")}
                </Button>
              </Show>
            </div>
          </Section>
        )}
      </Show>

      <Show when={reasons().length > 0}>
        <Section
          title={tk(t, "detail.reasons", { n: fmtInt(s().counts.failed) })}
        >
          <ul class="flex flex-col gap-2" data-testid="detail-reasons">
            <For each={reasons()}>
              {([reason, files]) => (
                <li class="rounded-lg border border-[var(--card-edge)] p-3">
                  <p class="break-words text-[13px] font-medium leading-5 text-destructive">
                    {reason}
                  </p>
                  <p class="mt-1 break-all text-xs leading-4 text-muted-foreground">
                    {files
                      .slice(0, 3)
                      .map((f) => relPath(g(), f))
                      .join(tk(t, "detail.name_sep"))}
                    {files.length > 3
                      ? tk(t, "detail.and_more", { n: files.length })
                      : ""}
                  </p>
                  <Show when={files.some(canRetry)}>
                    <Button
                      variant="outline"
                      class="mt-2 h-9 gap-1.5 px-3"
                      onClick={() => ops.retry(v(), files.filter(canRetry))}
                    >
                      <TbRefresh class="size-4" aria-hidden="true" />
                      {tk(t, "detail.retry_these", {
                        n: fmtInt(files.filter(canRetry).length),
                      })}
                    </Button>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Section>
      </Show>

      <Show when={g().kind === "sync" && syncErrors(sync()).length > 0}>
        <Section
          title={tk(t, "detail.sync_errors", {
            n: fmtInt(syncErrors(sync()).length),
          })}
        >
          <p class="mb-2 text-[13px] leading-5 text-muted-foreground">
            {tk(t, "detail.sync_no_retry")}
          </p>
          <SyncErrorList errors={syncErrors(sync())} />
        </Section>
      </Show>

      <Show when={s().media}>
        {(m) => (
          <Section title={tk(t, "detail.media")}>
            <p
              class={cn(
                "break-all text-[13px] leading-5",
                m().kind === "unrecognized" || m().kind === "failed"
                  ? "text-warning"
                  : "text-foreground",
              )}
            >
              {mediaText(t, s())}
            </p>
            <Show when={m().kind === "unrecognized" && ops.canOpenMedia(v())}>
              <Button
                variant="outline"
                class="mt-2 h-9 gap-1.5 px-3"
                data-testid="detail-media-correct"
                onClick={() => ops.correct(v())}
              >
                <TbWand class="size-4" aria-hidden="true" />
                {tk(t, "detail.correct")}
              </Button>
            </Show>
            <Show when={m().kind === "added" && ops.canOpenMedia(v())}>
              <Button
                variant="outline"
                class="mt-2 h-9 px-3"
                data-testid="detail-media-open"
                onClick={() => ops.openMedia(v())}
              >
                {tk(t, "detail.open_item")}
              </Button>
            </Show>
          </Section>
        )}
      </Show>

      <Show when={g().kind === "sync" && sync()}>
        {(snap) => (
          <Section title={tk(t, "detail.settings")}>
            <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px] leading-5">
              <dt class="text-muted-foreground">{tk(t, "detail.id")}</dt>
              <dd class="tabular-nums">{snap().id}</dd>
              <dt class="text-muted-foreground">
                {tk(t, "detail.concurrency")}
              </dt>
              <dd>
                {tk(t, "detail.concurrency_value", {
                  t: snap().spec.transfers,
                  c: snap().spec.checkers,
                })}
              </dd>
              <Show when={snap().spec.filters?.length}>
                <dt class="text-muted-foreground">
                  {tk(t, "detail.excluded")}
                </dt>
                <dd class="break-all">
                  {snap().spec.filters.join(tk(t, "list_sep"))}
                </dd>
              </Show>
              <Show when={snap().spec.pack?.enabled}>
                <dt class="text-muted-foreground">{tk(t, "detail.pack")}</dt>
                <dd>
                  {(snap().spec.pack?.threshold ?? 0) > 0
                    ? tk(t, "detail.pack_below", {
                        size: formatBytes(snap().spec.pack!.threshold),
                      })
                    : tk(t, "detail.pack_small")}
                </dd>
              </Show>
            </dl>
          </Section>
        )}
      </Show>

      <Section title={tk(t, "detail.time")}>
        <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-[13px] leading-5">
          <dt class="text-muted-foreground">{tk(t, "detail.started")}</dt>
          <dd class="tabular-nums" data-testid="detail-started">
            {s().startedAt !== undefined
              ? at(s().startedAt!)
              : tk(t, "detail.not_started")}
          </dd>
          <Show when={s().endedAt !== undefined}>
            <dt class="text-muted-foreground">{tk(t, "detail.ended")}</dt>
            <dd class="tabular-nums">{at(s().endedAt!)}</dd>
          </Show>
          <Show
            when={
              s().active &&
              s().etaMs !== undefined &&
              s().staleSince === undefined
            }
          >
            <dt class="text-muted-foreground">{tk(t, "detail.eta")}</dt>
            <dd class="tabular-nums">
              {tk(t, "detail.eta_value", {
                d: fmtDuration(t, s().etaMs) ?? "",
              })}
            </dd>
          </Show>
        </dl>
      </Section>

      {/* only a guessed grouping explains itself; what the user did needs no note */}
      <Show when={groupingNote(t, g())}>
        <p
          class="border-t border-[var(--card-edge)] pt-3 text-xs text-muted-foreground"
          data-testid="grouping-note"
        >
          {groupingNote(t, g())}
        </p>
      </Show>

      <Show when={g().kind !== "sync"}>
        <div class="flex flex-wrap gap-2 border-t border-[var(--card-edge)] pt-4">
          <Show when={targets().failed.length > 0}>
            <Button
              variant="outline"
              class="h-9 gap-1.5 px-3"
              data-testid="detail-retry-failed"
              onClick={() => ops.retry(v(), targets().failed)}
            >
              <TbRefresh class="size-4" aria-hidden="true" />
              {tk(t, "detail.retry_failed", {
                n: fmtInt(targets().failed.length),
              })}
            </Button>
          </Show>
          <Show when={targets().cancel.length > 0}>
            <Button
              variant="outline"
              class="h-9 gap-1.5 px-3"
              onClick={() => ops.cancel(v(), targets().cancel)}
            >
              <TbPlayerStop class="size-4" aria-hidden="true" />
              {tk(t, "detail.cancel_rest", {
                n: fmtInt(targets().cancel.length),
              })}
            </Button>
          </Show>
          <Show when={targets().removable}>
            <Button
              variant="ghost"
              class="h-9 gap-1.5 px-3"
              onClick={() => ops.removeGroup(v())}
            >
              <TbTrash class="size-4" aria-hidden="true" />
              {tk(t, "row.remove")}
            </Button>
          </Show>
        </div>
      </Show>
    </div>
  )
}

export const DetailSheet = (props: {
  open: boolean
  v?: View
  wide: boolean
  onClose: () => void
}) => {
  const t = useT()
  const ops = useOps()
  return (
    <Sheet
      open={props.open && !!props.v}
      onOpenChange={(o) => !o && props.onClose()}
    >
      <SheetContent
        side={props.wide ? "right" : "bottom"}
        showClose={false}
        data-testid="detail-sheet"
        class={cn(
          "flex flex-col gap-0 overflow-y-auto p-0",
          props.wide ? "w-full sm:max-w-lg" : "max-h-[88dvh] rounded-t-2xl",
        )}
      >
        <Show when={props.v}>
          {(v) => (
            <>
              <SheetHeader class="sticky top-0 z-10 space-y-0 border-b border-[var(--card-edge)] bg-background px-5 pb-3 pt-5 pr-14 text-left">
                <DialogPrimitive.CloseButton
                  as={Button}
                  variant="ghost"
                  size="icon"
                  aria-label={tk(t, "detail.close")}
                  class="absolute right-3 top-3"
                  data-testid="detail-close"
                >
                  <TbX class="size-5" aria-hidden="true" />
                </DialogPrimitive.CloseButton>
                <div class="flex items-start gap-3">
                  <KindTile kind={v().g.kind} />
                  <div class="min-w-0 flex-1">
                    <SheetTitle class="break-all text-base leading-6">
                      {groupTitle(t, v().g)}
                    </SheetTitle>
                    <SheetDescription class="text-[13px]">
                      {kindText(t, v().g)}
                    </SheetDescription>
                    <div class="mt-1.5">
                      <StatusChip
                        s={v().s}
                        now={ops.now()}
                        verb={kindVerb(t, v().g.kind)}
                      />
                    </div>
                  </div>
                </div>
              </SheetHeader>
              <div class="px-5 pb-6 pt-4">
                <Body v={v()} snapshot={ops.syncSnapshot(v())} />
              </div>
            </>
          )}
        </Show>
      </SheetContent>
    </Sheet>
  )
}
