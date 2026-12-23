// A batch's files, folded out under its row: failed first, then running,
// waiting, canceled, done; inside each, the natural order of the paths.
// Chips narrow it to one state; each file can be retried or canceled; the
// batch-wide buttons act on all of a state at once.
import { TbPlayerStop, TbRefresh, TbTrash } from "solid-icons/tb"
import { createMemo, createSignal, For, Show } from "solid-js"
import { Button } from "~/components/ui/button"
import { useT } from "~/hooks"
import type { UnifiedTask } from "~/platform/contracts/task"
import { cn } from "~/utils/cn"
import { formatBytes } from "../format"
import { basename, dirname } from "../paths"
import { compareFiles, type View } from "../sorting"
import { canRestart, canRetry, canStage, COMMIT_MS } from "../staged"
import { bytesOf, fileStateOf, relPath, type FileState } from "../summary"
import { StateIcon } from "./bits"
import { useOps } from "./context"
import { filesIn, fmtInt, fmtSpeed, pct, tk } from "./text"

const FIRST = 12
const CHIP_ORDER: readonly FileState[] = [
  "failed",
  "running",
  "queued",
  "canceled",
  "done",
]

const FileStateLine = (props: {
  f: UnifiedTask
  state: FileState
  path: string
}) => {
  const t = useT()
  const b = () => bytesOf(props.f)
  const percent = () => props.f.progress.percent ?? 0
  return (
    <div class="min-w-0 text-[13px] leading-5" data-testid="file-state">
      <Show when={props.state === "running"}>
        <div class="flex items-center gap-2">
          <div
            class={cn(
              "mini-bar min-w-12 flex-1",
              props.f.stale && "is-stalled",
            )}
            role="progressbar"
            aria-valuenow={Math.round(percent())}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-label={tk(t, "files.progress_of", {
              name: basename(props.path),
            })}
          >
            <span style={{ width: pct(percent() / 100) }} />
          </div>
          <span class="shrink-0 tabular-nums text-foreground">
            {pct(percent() / 100)}
          </span>
        </div>
        {/* each part on one line; a narrow row wraps between them, never
            inside "1.56 MiB/s" */}
        <div
          class={cn(
            "flex flex-wrap gap-x-1 tabular-nums",
            props.f.stale ? "text-warning" : "text-muted-foreground",
          )}
        >
          <Show when={!props.f.stale} fallback={tk(t, "files.no_progress")}>
            <span class="whitespace-nowrap">{`${formatBytes(b().done)} / ${formatBytes(b().total)}`}</span>
            <span class="whitespace-nowrap">{`· ${fmtSpeed(t, props.f.progress.speedBytesPerSecond)}`}</span>
          </Show>
        </div>
      </Show>
      {/* the whole reason, wrapped: a touch screen has no hover to read a
          cut one from a tooltip */}
      <Show when={props.state === "failed"}>
        <p class="break-words text-destructive" data-testid="file-error">
          {props.f.error?.message || tk(t, "files.failed")}
        </p>
      </Show>
      <Show when={props.state === "queued"}>
        <span class="tabular-nums text-muted-foreground">
          {tk(t, "files.queued", { size: formatBytes(b().total) })}
        </span>
      </Show>
      <Show when={props.state === "canceled"}>
        <span class="text-muted-foreground">{tk(t, "files.canceled")}</span>
      </Show>
      <Show when={props.state === "done"}>
        <span class="tabular-nums text-muted-foreground">
          {formatBytes(b().total)}
        </span>
      </Show>
    </div>
  )
}

interface Item {
  id: string
  f: UnifiedTask
  state: FileState
  path: string
}

export const FilePanel = (props: { v: View }) => {
  const t = useT()
  const ops = useOps()
  const v = () => props.v
  const [only, setOnly] = createSignal<FileState | "all">("all")
  const [all, setAll] = createSignal(false)

  const items = createMemo<Item[]>(() =>
    v()
      .g.files.map((f) => ({
        id: f.id,
        f,
        state: fileStateOf(f),
        path: relPath(v().g, f),
      }))
      .sort(compareFiles),
  )
  const byId = createMemo(() => new Map(items().map((x) => [x.id, x])))
  const counts = () => v().s.counts
  // The chip the user picked, while it still has files. Retrying every
  // failed file empties "failed" and its chip goes away; the list then shows
  // everything instead of an empty box (and picks "failed" up again if an
  // undo brings the failures back).
  const activeOnly = createMemo(() => {
    const o = only()
    return o === "all" || (counts()[o] ?? 0) > 0 ? o : "all"
  })
  const shownAll = createMemo(() =>
    activeOnly() === "all"
      ? items()
      : items().filter((x) => x.state === activeOnly()),
  )
  const shownIds = createMemo(() =>
    (all() ? shownAll() : shownAll().slice(0, FIRST)).map((x) => x.id),
  )
  const chips = () => [
    { key: "all" as const, label: tk(t, "files.all"), n: v().s.total },
    ...CHIP_ORDER.filter((k) => counts()[k] > 0).map((k) => ({
      key: k,
      label: tk(t, `state.${k}`),
      n: counts()[k],
    })),
  ]
  const unfinished = () => counts().running + counts().queued
  const cancelable = () =>
    filesIn(v().g, "running", "queued").filter((f) => canStage(f, "cancel"))
  const clearable = () =>
    filesIn(v().g, "done").filter((f) => canStage(f, "delete"))

  return (
    <div class="px-3.5 pb-4 pt-3 sm:px-4" data-testid="file-panel">
      <div class="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
        <div
          class="flex flex-wrap gap-1.5"
          role="group"
          aria-label={tk(t, "files.filter_label")}
        >
          <For each={chips()}>
            {(c) => (
              <button
                type="button"
                aria-pressed={activeOnly() === c.key}
                data-testid={`chip-${c.key}`}
                class={cn(
                  "inline-flex h-9 items-center gap-1.5 rounded-full border bg-transparent px-3 text-[13px] outline-none! transition-colors focus-visible:ring-[1.5px] focus-visible:ring-ring",
                  activeOnly() === c.key
                    ? "border-primary bg-primary/10 font-medium text-primary"
                    : "border-[var(--card-edge)] text-foreground hover:bg-accent",
                )}
                onClick={() => {
                  setOnly(c.key)
                  setAll(false)
                }}
              >
                <Show when={c.key !== "all"}>
                  <StateIcon state={c.key as FileState} class="size-3.5" />
                </Show>
                {c.label}
                <span class="tabular-nums text-muted-foreground">
                  {fmtInt(c.n)}
                </span>
              </button>
            )}
          </For>
        </div>
        {/* "retry N failed" is not repeated here: the row's own first
            button, right above, already offers it */}
        <div class="flex flex-wrap items-center gap-2">
          <Show when={unfinished() > 0 && cancelable().length > 0}>
            <Button
              variant="outline"
              class="h-9 gap-1.5 px-3"
              data-testid="files-cancel-rest"
              onClick={() => ops.cancel(v(), cancelable())}
            >
              <TbPlayerStop class="size-4" aria-hidden="true" />
              {tk(t, "files.cancel_rest", { n: fmtInt(cancelable().length) })}
            </Button>
          </Show>
          <Show when={clearable().length > 0 && v().s.total > counts().done}>
            <Button
              variant="ghost"
              class="h-9 gap-1.5 px-3"
              data-testid="files-clear-done"
              onClick={() => ops.clear(v(), clearable())}
            >
              <TbTrash class="size-4" aria-hidden="true" />
              {tk(t, "files.clear_done", { n: fmtInt(clearable().length) })}
            </Button>
          </Show>
        </div>
      </div>
      <p class="mt-1.5 text-xs text-muted-foreground">
        {tk(t, "files.hint", { s: COMMIT_MS / 1000 })}
      </p>

      <ul class="mt-2 divide-y divide-[var(--card-edge)] overflow-hidden rounded-lg border border-[var(--card-edge)]">
        <For
          each={shownIds()}
          fallback={
            <li
              class="px-3 py-3 text-[13px] text-muted-foreground"
              data-testid="file-empty"
            >
              {tk(t, "files.empty")}
            </li>
          }
        >
          {(id) => {
            const x = () => byId().get(id)
            return (
              <Show when={x()}>
                {(it) => {
                  const dir = () => dirname(it().path)
                  const name = () => basename(it().path) || it().path
                  return (
                    <li
                      class="grid min-h-12 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-1.5 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,15rem)_5.5rem]"
                      data-testid="file-row"
                      data-state={it().state}
                      data-task-id={it().id}
                    >
                      <StateIcon
                        state={it().f.stale ? "stalled" : it().state}
                        class="row-span-2 self-start sm:row-span-1 sm:self-center"
                      />
                      <div class="min-w-0">
                        <p
                          class="truncate text-sm leading-5 text-foreground"
                          title={it().path}
                        >
                          {name()}
                        </p>
                        <Show
                          when={dir() !== "." && dir() !== "/" && dir() !== ""}
                        >
                          <p class="truncate text-xs leading-4 text-muted-foreground">
                            {dir()}
                          </p>
                        </Show>
                      </div>
                      <div class="col-start-2 row-start-2 min-w-0 sm:col-start-auto sm:row-start-auto">
                        <FileStateLine
                          f={it().f}
                          state={it().state}
                          path={it().path}
                        />
                      </div>
                      <div class="col-start-3 row-span-2 row-start-1 flex justify-end sm:col-start-auto sm:row-span-1 sm:row-start-auto">
                        <Show when={canRetry(it().f) || canRestart(it().f)}>
                          <Button
                            variant="ghost"
                            class="h-9 gap-1 px-2.5 text-primary"
                            aria-label={tk(t, "files.retry_label", {
                              name: name(),
                            })}
                            data-testid="file-retry"
                            onClick={() =>
                              ops.retry(
                                v(),
                                [it().f],
                                it().f.stale ? "stalled" : undefined,
                              )
                            }
                          >
                            <TbRefresh class="size-4" aria-hidden="true" />
                            {tk(t, "files.retry")}
                          </Button>
                        </Show>
                        <Show
                          when={
                            (it().state === "queued" ||
                              it().state === "running") &&
                            !it().f.stale &&
                            canStage(it().f, "cancel")
                          }
                        >
                          <Button
                            variant="ghost"
                            class="h-9 gap-1 px-2.5"
                            aria-label={tk(t, "files.cancel_label", {
                              name: name(),
                            })}
                            data-testid="file-cancel"
                            onClick={() => ops.cancel(v(), [it().f])}
                          >
                            <TbPlayerStop class="size-4" aria-hidden="true" />
                            {tk(t, "files.cancel")}
                          </Button>
                        </Show>
                      </div>
                    </li>
                  )
                }}
              </Show>
            )
          }}
        </For>
      </ul>
      <Show when={!all() && shownAll().length > FIRST}>
        <Button
          variant="ghost"
          class="mt-1 h-9 w-full text-primary"
          data-testid="show-rest"
          onClick={() => setAll(true)}
        >
          {tk(t, "files.show_rest", { n: fmtInt(shownAll().length - FIRST) })}
        </Button>
      </Show>
    </div>
  )
}
