// The transfers page: one row per user operation (a folder upload, a folder
// copy, an offline download and its transfers, a sync job), in an order the
// page names, with what needs the user first. Files fold out in place; the
// drawer has everything about one operation.
import { useSearchParams } from "@solidjs/router"
import {
  TbArrowDown,
  TbChevronDown,
  TbPlayerPause,
  TbPlus,
  TbSettings,
  TbTrash,
  TbX,
} from "solid-icons/tb"
import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  onCleanup,
  onMount,
  Show,
  untrack,
} from "solid-js"
import { Button } from "~/components/ui/button"
import { Fold } from "~/components/ui/collapsible"
import { Skeleton } from "~/components/ui/skeleton"
import { useRouter, useT, useTitle } from "~/hooks"
import { me } from "~/store"
import { UserMethods } from "~/types"
import { cn } from "~/utils/cn"
import { joinBase } from "~/utils/path"
import { filesLinkFor, touchesPath } from "../files/tasks-for-path"
import { useTopBarSlots } from "../shell/topbar-slot"
import { isFilterKey } from "./adapter"
import { BandwidthPopover } from "./BandwidthPopover"
import { formatBytes } from "./format"
import { NewSyncDialog } from "./NewSyncDialog"
import { createTransferActions, createFlash } from "./ops/actions"
import { OpsContext, createMediaQuery, type Ops } from "./ops/context"
import { DetailSheet } from "./ops/DetailSheet"
import { createFlip } from "./ops/flip"
import { Overview, totalsOf, type Focus } from "./ops/Overview"
import { TaskRow } from "./ops/TaskRow"
import { fmtInt, groupTitle, searchHay, sortText, tk } from "./ops/text"
import { Toolbar, type KindFilter } from "./ops/Toolbar"
import { createClock, createViews } from "./ops/views"
import { transfers } from "./service"
import {
  compareViews,
  movedCount,
  sortKeyInfo,
  type SortKey,
  type View,
} from "./sorting"
import { canStage, COMMIT_MS } from "./staged"

const TRANSFER_SETTINGS = "/@manage/settings/transfer"

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)

const matches = (v: View, q: string) => {
  if (!q) return true
  const s = q.toLowerCase()
  return searchHay(v).some((x) => x?.toLowerCase().includes(s))
}

type PinReason = "expanded" | "manual"

const TransfersPage = () => {
  const t = useT()
  useTitle(() => t("transfers.title"))
  const [params, setParams] = useSearchParams()
  const { to } = useRouter()

  // A fast cadence while this page is open (and something is running).
  const release = transfers.watch()
  onCleanup(() => {
    release()
    transfers.openJob(undefined)
  })

  // ---- who may see what --------------------------------------------------
  const isAdmin = () => UserMethods.is_admin(me())
  const syncOn = () => isAdmin() && transfers.syncAvailable()
  const [newOpen, setNewOpen] = createSignal(false)
  useTopBarSlots(() => ({
    right: () => (
      <Show when={isAdmin()}>
        <div class="mr-1 flex items-center gap-2">
          <Show when={syncOn()}>
            <BandwidthPopover />
            <Button
              size="sm"
              data-testid="new-sync"
              onClick={() => setNewOpen(true)}
            >
              <TbPlus class="mr-1.5 size-4" />
              {t("transfers.sync.new_job")}
            </Button>
          </Show>
          {/* the quick way to the threads, limits and bandwidth (§0.2 设置归位) */}
          <Button
            as="a"
            href={joinBase(TRANSFER_SETTINGS)}
            variant="ghost"
            size="icon"
            data-testid="transfer-settings-link"
            aria-label={t("settings.items.transfers.title")}
            title={t("settings.items.transfers.title")}
            onClick={(e: MouseEvent) => {
              if (e.button !== 0 || e.metaKey || e.ctrlKey) return
              e.preventDefault()
              to(TRANSFER_SETTINGS)
            }}
          >
            <TbSettings class="size-4" />
          </Button>
        </div>
      </Show>
    ),
  }))
  // The command palette opens the new-job dialog through ?new=sync.
  createEffect(() => {
    if (params.new === undefined) return
    const cap = transfers.syncCapability()
    if (cap === "unknown") return
    if (params.new === "sync" && syncOn()) setNewOpen(true)
    setParams({ new: undefined }, { replace: true })
  })

  // ---- data --------------------------------------------------------------
  // Finished sync jobs (the sync API's history) are rows too, and a ?task=
  // link can point at one.
  const [historyLoaded, setHistoryLoaded] = createSignal(false)
  onMount(() => {
    void transfers.loadHistory().finally(() => setHistoryLoaded(true))
    // the user is looking at the failures now: the badge dot goes (P1-1)
    transfers.markFailedSeen()
  })
  createEffect(
    on(
      () => transfers.failedUnseenCount(),
      (n) => {
        if (n > 0 && !document.hidden) transfers.markFailedSeen()
      },
    ),
  )
  const allTasks = createMemo(() => {
    const live = transfers.tasks()
    const ids = new Set(live.map((x) => x.id))
    return [...live, ...transfers.history().filter((x) => !ids.has(x.id))]
  })
  const { views, byId, viewOfTask } = createViews(allTasks)
  const clock = createClock()

  // ---- what the user chose -----------------------------------------------
  const query = () => String(one(params.q) ?? "")
  const kind = createMemo<KindFilter>(() => {
    const v = one(params.type)
    const k = isFilterKey(v) ? v : "all"
    return k === "sync" && !syncOn() ? "all" : k
  })
  // ?path=/dir narrows the list to operations that touch that folder (the
  // Files page links here from its status card).
  const pathFilter = createMemo(() => {
    const v = one(params.path)
    return v && v.startsWith("/") ? v : undefined
  })
  const [focus, setFocus] = createSignal<Focus>()
  const [sortKey, setSortKey] = createSignal<SortKey>("status")
  const [desc, setDesc] = createSignal(false)
  const [expanded, setExpanded] = createSignal<ReadonlySet<string>>(new Set())
  const [historyOpen, setHistoryOpen] = createSignal(false)
  const [detailId, setDetailId] = createSignal<string>()
  const [detailOpen, setDetailOpen] = createSignal(false)
  const wide = createMediaQuery("(min-width: 640px)")

  const passes = (v: View) =>
    (kind() === "all" || v.g.kind === kind()) &&
    matches(v, query().trim()) &&
    (!pathFilter() || v.g.members.some((m) => touchesPath(m, pathFilter()!))) &&
    (focus() === "failed"
      ? v.s.counts.failed > 0
      : focus() === "stalled"
        ? v.s.staleSince !== undefined
        : true)

  const mainViews = createMemo(() => views().filter((v) => v.s.tier < 4))
  // History follows the order the toolbar names; "status first" has nothing
  // to rank there (every row has ended), so it lists the latest ended first.
  const historyViews = createMemo(() => {
    const list = views().filter((v) => v.s.tier === 4 && passes(v))
    return sortKey() === "status"
      ? list.sort(
          (a, b) =>
            (b.s.endedAt ?? b.s.createdAt) - (a.s.endedAt ?? a.s.createdAt) ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        )
      : list.sort(compareViews(sortKey(), desc()))
  })
  /** A sync job's history is the sync API's; the task endpoints cannot delete it. */
  const clearableHistory = createMemo(() =>
    historyViews().filter((v) => v.g.kind !== "sync"),
  )
  const liveOrder = createMemo(() =>
    mainViews()
      .filter(passes)
      .sort(compareViews(sortKey(), desc()))
      .map((v) => v.id),
  )

  // ---- automatic reordering, and pausing it -------------------------------
  // While paused the rows keep their places (numbers still move); rows that
  // join go to the end, rows that leave go. The page says why it is paused
  // and how many rows would move.
  const [pinned, setPinned] = createSignal<readonly string[]>()
  const [pinReason, setPinReason] = createSignal<PinReason>()
  const shown = createMemo(() => {
    const live = liveOrder()
    const pin = pinned()
    if (!pin) return live
    const set = new Set(live)
    const kept = pin.filter((id) => set.has(id))
    const keptSet = new Set(kept)
    return [...kept, ...live.filter((id) => !keptSet.has(id))]
  })
  const moved = createMemo(() =>
    pinned() ? movedCount(shown(), liveOrder()) : 0,
  )
  const pause = (reason: PinReason) =>
    batch(() => {
      setPinned(untrack(shown))
      setPinReason(reason)
    })
  const resume = () =>
    batch(() => {
      setPinned(undefined)
      setPinReason(undefined)
    })
  const applyLatest = () => setPinned(untrack(liveOrder))
  /** A change the user asked for reorders at once, paused or not. */
  const userReorder = (fn: () => void) => {
    batch(fn)
    if (untrack(pinned)) setPinned(untrack(liveOrder))
  }

  // ---- rows that move glide ----------------------------------------------
  let listEl: HTMLDivElement | undefined
  createFlip(() => listEl, shown)

  // ---- actions -----------------------------------------------------------
  const { flashing, flashRows } = createFlash()
  const open = (dir: string, highlight?: string) => {
    setDetailOpen(false)
    to(filesLinkFor({ dir, highlight }))
  }
  const actions = createTransferActions({
    t,
    store: transfers,
    flashRows,
    open,
    onRemoveGroup: () => setDetailOpen(false),
  })
  const openDetail = (id: string) => {
    setDetailId(id)
    setDetailOpen(true)
  }
  const ops: Ops = {
    ...actions,
    now: clock,
    isOpen: (id) => expanded().has(id),
    toggle: (id) => {
      const next = new Set(expanded())
      if (next.has(id)) next.delete(id)
      else next.add(id)
      setExpanded(next)
      if (next.size > 0 && !pinned()) pause("expanded")
      if (next.size === 0 && pinReason() === "expanded") resume()
    },
    detail: openDetail,
    flashing,
  }

  const clearHistory = () => {
    const vs = clearableHistory()
    const kept = historyViews().length - vs.length
    const ids = vs.flatMap((v) =>
      v.g.members.filter((m) => canStage(m, "delete")).map((m) => m.id),
    )
    actions.run(
      "delete",
      ids,
      () => tk(t, "toast.history_cleared", { n: fmtInt(vs.length) }),
      tk(t, "toast.removed_desc", { s: COMMIT_MS / 1000 }) +
        (kept > 0 ? tk(t, "toast.history_sync_kept", { n: fmtInt(kept) }) : ""),
      [],
    )
  }

  // ---- the numbers on top -------------------------------------------------
  const totals = createMemo(() => totalsOf(views()))
  const kindCounts = createMemo(() => {
    const c: Partial<Record<View["g"]["kind"], number>> = {}
    for (const v of views()) c[v.g.kind] = (c[v.g.kind] ?? 0) + 1
    return c
  })

  const pinText = () => {
    if (pinReason() === "expanded") {
      const names = [...expanded()]
        .map((id) => byId().get(id))
        .filter((v): v is View => !!v)
        .map((v) => groupTitle(t, v.g))
      return tk(t, "pin.expanded", {
        name: names[0] ?? tk(t, "pin.a_task"),
        more: names.length > 1 ? tk(t, "pin.more", { n: names.length }) : "",
      })
    }
    return tk(t, "pin.manual")
  }

  // ---- a filter that only history answers ---------------------------------
  // Searching or picking a kind whose rows have all ended would leave the
  // main list empty above a folded history: unfold it and say so in a line.
  const filtering = () =>
    !!(query().trim() || kind() !== "all" || focus() || pathFilter())
  const onlyInHistory = createMemo(
    () => filtering() && shown().length === 0 && historyViews().length > 0,
  )
  createEffect(on(onlyInHistory, (yes) => yes && setHistoryOpen(true)))

  const setFocusTo = (f: Focus | undefined) => {
    userReorder(() => setFocus(f))
    if (f === "failed") transfers.markFailedSeen()
  }
  const clearFilters = () =>
    userReorder(() => {
      setFocus(undefined)
      setParams(
        { q: undefined, type: undefined, path: undefined },
        { replace: true },
      )
    })

  // ---- ?task=<id> ---------------------------------------------------------
  // Opens the drawer of the row the task is in, once the list (and the sync
  // history, which a finished job is in) has loaded, then drops the parameter
  // so closing the drawer does not reopen it. An id the list does not have
  // waits for the history whatever its form (a finished job is found by its
  // bare id too); loading the history always ends, so a link to nothing
  // still goes.
  createEffect(() => {
    const raw = one(params.task)
    if (!raw || !transfers.loaded()) return
    const v = untrack(() => viewOfTask(raw))
    if (!v && !historyLoaded()) return
    if (v) {
      if (v.s.tier === 4) setHistoryOpen(true)
      openDetail(v.id)
      flashRows([v.id])
    }
    setParams({ task: undefined }, { replace: true })
  })

  const detailView = () => {
    const id = detailId()
    return id === undefined ? undefined : byId().get(id)
  }
  const closeDetail = () => setDetailOpen(false)
  // a drawer whose row went away (cleared, or regrouped) closes
  createEffect(() => {
    if (detailOpen() && detailId() !== undefined && !detailView())
      setDetailOpen(false)
  })

  // ---- the one sync job whose events are fetched ---------------------------
  // The store follows one job at a time: the drawer's, else the sync row
  // opened last. Only a change of job reaches the store, not every poll's
  // new row object (P0-1); closing the drawer over a row still open keeps it.
  const watchedJob = createMemo(() => {
    if (detailOpen()) {
      const id = detailView()?.g.sync?.id
      if (id !== undefined) return id
    }
    const opened = [...expanded()]
    for (let i = opened.length - 1; i >= 0; i--) {
      const id = byId().get(opened[i])?.g.sync?.id
      if (id !== undefined) return id
    }
    return undefined
  })
  createEffect(on(watchedJob, (id) => transfers.openJob(id)))

  const row = (id: string, compact?: boolean) => (
    <Show when={byId().get(id)}>
      {(v) => <TaskRow v={v()} compact={compact} />}
    </Show>
  )

  return (
    <OpsContext.Provider value={ops}>
      <div class="mx-auto flex w-full max-w-[1200px] flex-col gap-3 px-3 py-4 sm:gap-4 sm:px-6 sm:py-6">
        {/* the TopBar carries the visible title; this keeps the page landmark */}
        <h1 class="sr-only">{t("transfers.title")}</h1>

        <Show when={pathFilter()}>
          {(p) => (
            <div
              data-testid="path-filter"
              class="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2 text-sm"
            >
              <span class="min-w-0 break-all">
                {t("transfers.path_filter.showing", { path: p() })}
              </span>
              <Button
                size="sm"
                variant="outline"
                class="ml-auto h-9"
                onClick={() =>
                  userReorder(() =>
                    setParams({ path: undefined }, { replace: true }),
                  )
                }
              >
                {t("transfers.path_filter.clear")}
              </Button>
            </div>
          )}
        </Show>

        <Overview totals={totals()} focus={focus()} onFocus={setFocusTo} />

        <main
          class="flex flex-col gap-3 rounded-xl bg-[var(--files-card-bg)] p-2.5 shadow-[var(--files-card-shadow)] sm:p-4"
          data-testid="transfers-main"
        >
          <Toolbar
            query={query()}
            onQuery={(q) =>
              userReorder(() =>
                setParams({ q: q || undefined }, { replace: true }),
              )
            }
            kind={kind()}
            onKind={(k) =>
              userReorder(() =>
                setParams(
                  { type: k === "all" ? undefined : k },
                  { replace: true },
                ),
              )
            }
            counts={kindCounts()}
            total={views().length}
            sortKey={sortKey()}
            desc={desc()}
            onSort={(key, reverse) =>
              userReorder(() => {
                const changed = key !== sortKey()
                setSortKey(key)
                setDesc(changed ? sortKeyInfo(key).defaultDesc : reverse)
              })
            }
            paused={!!pinned()}
            onTogglePause={() => (pinned() ? resume() : pause("manual"))}
          />

          <Show when={focus()}>
            {(f) => (
              <div
                class="flex flex-wrap items-center gap-2 rounded-lg bg-primary/10 px-3 py-1.5 text-[13px] text-primary"
                data-testid="focus-bar"
              >
                <span class="min-w-0 flex-1">
                  {tk(t, `focus.${f()}`)}
                  {tk(t, "focus.count", {
                    n: fmtInt(shown().length + historyViews().length),
                  })}
                </span>
                <Button
                  variant="ghost"
                  class="h-9 gap-1 px-2.5 text-primary"
                  onClick={() => setFocusTo(undefined)}
                >
                  <TbX class="size-4" aria-hidden="true" />
                  {tk(t, "focus.show_all")}
                </Button>
              </div>
            )}
          </Show>

          <Show when={pinned()}>
            <div
              class="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-dashed border-primary/50 px-3 py-1.5 text-[13px]"
              data-testid="pin-bar"
              role="status"
            >
              <TbPlayerPause
                class="size-4 shrink-0 text-primary"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1 text-foreground">
                {pinText()}
                <Show when={moved() > 0}>
                  <span class="text-muted-foreground">
                    {tk(t, "pin.moved", {
                      label: sortText(t, sortKey(), "label"),
                      n: fmtInt(moved()),
                    })}
                  </span>
                </Show>
              </span>
              <Show when={moved() > 0}>
                <Button
                  variant="ghost"
                  class="h-9 px-2.5 text-primary"
                  onClick={applyLatest}
                  data-testid="apply-latest"
                >
                  {tk(t, "pin.apply")}
                </Button>
              </Show>
            </div>
          </Show>

          <Show
            when={transfers.loaded()}
            fallback={
              <div class="flex flex-col gap-2" data-testid="task-list-loading">
                <For each={[0, 1, 2]}>
                  {() => <Skeleton class="h-28 rounded-xl" />}
                </For>
              </div>
            }
          >
            <div
              ref={listEl}
              class="flex flex-col gap-2"
              data-testid="task-list"
            >
              <For each={shown()}>{(id) => row(id)}</For>
            </div>
            <Show when={onlyInHistory()}>
              <p
                class="flex items-center gap-1.5 px-1 text-[13px] text-muted-foreground"
                data-testid="only-history"
                role="status"
              >
                <TbArrowDown class="size-4 shrink-0" aria-hidden="true" />
                {tk(t, "only_history")}
              </p>
            </Show>
            <Show when={shown().length === 0 && !onlyInHistory()}>
              <div
                class="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--card-edge)] px-4 py-10 text-center"
                data-testid="empty"
              >
                <Show
                  when={filtering()}
                  fallback={
                    <p class="text-sm text-foreground">{tk(t, "empty")}</p>
                  }
                >
                  <p
                    class="text-sm text-foreground"
                    data-testid="search-no-match"
                  >
                    {tk(t, "no_match")}
                  </p>
                  <Button
                    variant="outline"
                    class="h-9 px-3"
                    onClick={clearFilters}
                  >
                    {tk(t, "clear_filters")}
                  </Button>
                </Show>
              </div>
            </Show>

            <section
              class="mt-1"
              aria-label={tk(t, "history.label")}
              data-testid="history"
            >
              <div class="flex flex-wrap items-center gap-2 border-t border-[var(--card-edge)] pt-3">
                <Button
                  variant="ghost"
                  class="h-9 min-w-0 flex-1 justify-start gap-2 px-2 text-left"
                  aria-expanded={historyOpen()}
                  data-testid="history-toggle"
                  onClick={() => setHistoryOpen(!historyOpen())}
                >
                  <TbChevronDown
                    class={cn(
                      "size-4 shrink-0 transition-transform",
                      historyOpen() && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                  <span class="shrink-0 whitespace-nowrap font-semibold">
                    {tk(t, "history.title")}
                  </span>
                  <span
                    class="truncate font-normal text-muted-foreground"
                    title={tk(t, "history.tooltip")}
                  >
                    {tk(t, "history.summary", {
                      n: fmtInt(historyViews().length),
                      size: formatBytes(
                        historyViews().reduce((n, v) => n + v.s.bytesTotal, 0),
                      ),
                    })}
                    <span class="hidden sm:inline">
                      {tk(t, "history.hint")}
                    </span>
                  </span>
                </Button>
                {/* names what it clears; hidden when only sync jobs (which it
                    cannot clear) are left */}
                <Show when={clearableHistory().length > 0}>
                  <Button
                    variant="ghost"
                    class="h-9 gap-1.5 px-2.5 text-muted-foreground"
                    onClick={clearHistory}
                    data-testid="history-clear"
                    aria-label={
                      tk(t, "history.clear_label", {
                        n: clearableHistory().length,
                      }) +
                      (clearableHistory().length < historyViews().length
                        ? tk(t, "history.clear_label_sync")
                        : "")
                    }
                  >
                    <TbTrash class="size-4" aria-hidden="true" />
                    {clearableHistory().length === historyViews().length &&
                    !filtering()
                      ? tk(t, "history.clear_all")
                      : tk(t, "history.clear_n", {
                          n: fmtInt(clearableHistory().length),
                        })}
                  </Button>
                </Show>
              </div>
              <Fold open={historyOpen()}>
                <div
                  class="flex flex-col gap-2 pt-2"
                  data-testid="history-list"
                >
                  <For each={historyViews().map((v) => v.id)}>
                    {(id) => row(id, true)}
                  </For>
                </div>
              </Fold>
            </section>
          </Show>
        </main>
      </div>
      <DetailSheet
        open={detailOpen()}
        v={detailView()}
        wide={wide()}
        onClose={closeDetail}
      />
      <Show when={syncOn()}>
        <NewSyncDialog
          open={newOpen()}
          onOpenChange={setNewOpen}
          onCreated={(snap) => {
            void transfers.refresh({ full: false }).then(() => {
              const v = untrack(() => viewOfTask(`sync:${snap.id}`))
              if (v) openDetail(v.id)
            })
          }}
        />
      </Show>
    </OpsContext.Provider>
  )
}

export default TransfersPage
