import {
  createEffect,
  createMemo,
  For,
  onCleanup,
  Show,
  untrack,
} from "solid-js"
import { Button } from "~/components/ui/button"
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "~/components/ui/sheet"
import { useRouter, useT } from "~/hooks"
import { motionLevel } from "~/platform/motion"
import { cn } from "~/utils/cn"
import { filesLinkFor } from "../files/tasks-for-path"
import {
  highlighted,
  setTaskCenterOpen,
  taskCenterOpen,
} from "../shell/task-center"
import { DRAWER_LIMIT, DRAWER_RECENT_MS } from "./adapter"
import { createFlash, createTransferActions } from "./ops/actions"
import { OpsContext, type Ops } from "./ops/context"
import { TaskRow } from "./ops/TaskRow"
import { createClock, createViews } from "./ops/views"
import { transfers } from "./service"
import { compareViews, type View } from "./sorting"

/** Running operations, and those that ended in the last ten minutes. */
export const drawerViews = (views: readonly View[], now: number): View[] =>
  views
    .filter(
      (v) =>
        v.s.active ||
        v.s.counts.queued > 0 ||
        v.s.counts.running > 0 ||
        (v.s.endedAt !== undefined && now - v.s.endedAt <= DRAWER_RECENT_MS),
    )
    .sort(compareViews("status", false))
    .slice(0, DRAWER_LIMIT)

/** Mounted while the drawer is open: the rows, their clock and actions. */
const TaskCenterList = (props: { goAll: (taskId?: string) => void }) => {
  const t = useT()
  const { to } = useRouter()
  const { views, byId } = createViews(() => transfers.tasks())
  const clock = createClock()
  const list = createMemo(() => drawerViews(views(), clock()))
  const { flashing, flashRows } = createFlash()
  const actions = createTransferActions({
    t,
    store: transfers,
    flashRows,
    open: (dir, highlight) => {
      setTaskCenterOpen(false)
      to(filesLinkFor({ dir, highlight }))
    },
  })
  // the drawer has no room for the files or the details: a row opens its
  // place on the Transfers page
  const ops: Ops = {
    ...actions,
    now: clock,
    isOpen: () => false,
    toggle: (id) => props.goAll(byId().get(id)?.g.members[0]?.id),
    detail: (id) => props.goAll(byId().get(id)?.g.members[0]?.id),
    flashing,
  }

  // Bring the tasks an action just created into view, once per highlight: the
  // row may only arrive with the next poll, so wait for it while it is lit.
  let scrolledFor: ReadonlySet<string> | undefined
  let listEl: HTMLDivElement | undefined
  createEffect(() => {
    const ids = highlighted()
    list()
    if (ids.size === 0) {
      scrolledFor = undefined
      return
    }
    if (scrolledFor === ids) return
    const row = [
      ...(listEl?.querySelectorAll<HTMLElement>("[data-task-ids]") ?? []),
    ].find((el) =>
      (el.dataset.taskIds ?? "").split(" ").some((id) => ids.has(id)),
    )
    if (!row) return
    scrolledFor = ids
    row.scrollIntoView({
      block: "nearest",
      behavior: motionLevel() === "expressive" ? "smooth" : "auto",
    })
  })

  return (
    <OpsContext.Provider value={ops}>
      <div
        ref={listEl}
        class="-mx-1 flex flex-1 flex-col gap-2 overflow-y-auto p-1"
        data-testid="task-center-list"
      >
        <Show
          when={list().length > 0}
          fallback={
            <p class="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t("shell.task_center.empty")}
            </p>
          }
        >
          <For each={list().map((v) => v.id)}>
            {(id) => (
              <Show when={byId().get(id)}>
                {(v) => {
                  const lit = () =>
                    v().g.members.some((m) => highlighted().has(m.id))
                  return (
                    <div
                      data-task-ids={v()
                        .g.members.map((m) => m.id)
                        .join(" ")}
                      data-task-id={v().g.members[0]?.id}
                      data-highlight={lit() ? "" : undefined}
                      class={cn("rounded-xl", lit() && "ring-2 ring-primary")}
                    >
                      <TaskRow v={v()} compact />
                    </div>
                  )
                }}
              </Show>
            )}
          </For>
        </Show>
      </div>
    </OpsContext.Provider>
  )
}

/** Global drawer (tablet/desktop): running and just-finished operations at a glance. */
const TaskCenter = () => {
  const t = useT()
  const { to } = useRouter()

  // Opening the drawer counts as having seen the current failures, and asks
  // the store for its fast polling cadence while it stays open.
  createEffect(() => {
    if (!taskCenterOpen()) return
    // untrack: both calls read and write store signals, which would re-run
    // this effect forever.
    const release = untrack(() => {
      transfers.markFailedSeen()
      return transfers.watch()
    })
    onCleanup(release)
  })

  const goAll = (taskId?: string) => {
    setTaskCenterOpen(false)
    to(
      taskId ? `/@transfers?task=${encodeURIComponent(taskId)}` : "/@transfers",
    )
  }

  return (
    <Sheet open={taskCenterOpen()} onOpenChange={setTaskCenterOpen}>
      <SheetContent class="flex w-[460px] max-w-full flex-col gap-4 sm:max-w-[460px]">
        <SheetHeader>
          <SheetTitle>{t("shell.task_center.title")}</SheetTitle>
          <p class="text-sm text-muted-foreground">
            {t("shell.task_center.running", { count: transfers.activeCount() })}
          </p>
        </SheetHeader>
        <TaskCenterList goAll={goAll} />
        <Button
          variant="outline"
          class="h-9"
          data-testid="task-center-all"
          onClick={() => goAll()}
        >
          {t("shell.task_center.view_all")}
        </Button>
      </SheetContent>
    </Sheet>
  )
}

export default TaskCenter
