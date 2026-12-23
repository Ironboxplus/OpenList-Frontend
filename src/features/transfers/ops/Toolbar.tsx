// Search, kind filter, the order of the list, and whether it may reorder by
// itself. The sort is always named on its button with its direction, so the
// order on screen is never a guess.
import {
  TbArrowDown,
  TbArrowUp,
  TbArrowsSort,
  TbChevronDown,
  TbFilter,
  TbPlayerPause,
  TbPlayerPlay,
  TbSearch,
  TbX,
} from "solid-icons/tb"
import { For, Show } from "solid-js"
import { Dynamic } from "solid-js/web"
import { Button } from "~/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "~/components/ui/dropdown-menu"
import { SortMenuItems } from "~/components/ui/sort-menu"
import { useT } from "~/hooks"
import { cn } from "~/utils/cn"
import type { Kind } from "../grouping"
import { isSortKey, SORT_KEYS, type SortKey } from "../sorting"
import { isKind, KIND_ORDER, KINDS } from "./kinds"
import { fmtInt, kindLabel, sortText, tk } from "./text"

export type KindFilter = Kind | "all"

interface KindProps {
  kind: KindFilter
  onKind: (k: KindFilter) => void
  counts: Partial<Record<Kind, number>>
  total: number
}

const present = (counts: KindProps["counts"]): KindFilter[] => [
  "all",
  ...KIND_ORDER.filter((k) => (counts[k] ?? 0) > 0),
]

const KindChips = (props: KindProps) => {
  const t = useT()
  return (
    <div
      class="hidden flex-wrap gap-1.5 sm:flex"
      role="group"
      aria-label={tk(t, "toolbar.kind_label")}
    >
      <For each={present(props.counts)}>
        {(k) => (
          <button
            type="button"
            aria-pressed={props.kind === k}
            data-testid={`kind-${k}`}
            class={cn(
              "inline-flex h-9 items-center gap-1.5 rounded-full border bg-transparent px-3 text-[13px] outline-none! transition-colors focus-visible:ring-[1.5px] focus-visible:ring-ring",
              props.kind === k
                ? "border-primary bg-primary/10 font-medium text-primary"
                : "border-[var(--card-edge)] text-foreground hover:bg-accent",
            )}
            onClick={() => props.onKind(k)}
          >
            <Show when={k !== "all" && k}>
              {(kk) => (
                <Dynamic
                  component={KINDS[kk() as Kind].icon}
                  class="size-4"
                  style={{ color: KINDS[kk() as Kind].color }}
                  aria-hidden="true"
                />
              )}
            </Show>
            {k === "all" ? tk(t, "toolbar.all") : kindLabel(t, k)}
            <span class="tabular-nums text-muted-foreground">
              {fmtInt(k === "all" ? props.total : (props.counts[k] ?? 0))}
            </span>
          </button>
        )}
      </For>
    </div>
  )
}

const KindMenu = (props: KindProps) => {
  const t = useT()
  return (
    <DropdownMenu placement="bottom-start">
      <DropdownMenuTrigger
        as={Button}
        variant="outline"
        class="h-9 gap-1.5 px-3 sm:hidden"
        data-testid="kind-menu"
      >
        <TbFilter class="size-4" aria-hidden="true" />
        {props.kind === "all"
          ? tk(t, "toolbar.all_kinds")
          : kindLabel(t, props.kind)}
        <TbChevronDown
          class="size-4 text-muted-foreground"
          aria-hidden="true"
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent class="min-w-48">
        <DropdownMenuRadioGroup
          value={props.kind}
          onChange={(k) => props.onKind(isKind(k) ? k : "all")}
        >
          <For each={present(props.counts)}>
            {(k) => (
              <DropdownMenuRadioItem value={k} class="min-h-9" closeOnSelect>
                {k === "all" ? tk(t, "toolbar.all_kinds") : kindLabel(t, k)}
                <span class="ml-auto pl-4 tabular-nums text-muted-foreground">
                  {fmtInt(k === "all" ? props.total : (props.counts[k] ?? 0))}
                </span>
              </DropdownMenuRadioItem>
            )}
          </For>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const Toolbar = (
  props: KindProps & {
    query: string
    onQuery: (q: string) => void
    sortKey: SortKey
    desc: boolean
    onSort: (key: SortKey, desc: boolean) => void
    paused: boolean
    onTogglePause: () => void
  },
) => {
  const t = useT()
  const dirText = () => sortText(t, props.sortKey, props.desc ? "desc" : "asc")
  return (
    <div class="flex flex-col gap-2" data-testid="toolbar">
      <div class="flex flex-wrap items-center gap-2">
        <label class="relative flex h-9 min-w-0 flex-1 basis-40 items-center sm:max-w-xs">
          <span class="sr-only">{tk(t, "toolbar.search_label")}</span>
          <TbSearch
            class="pointer-events-none absolute left-2.5 size-4 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={props.query}
            data-testid="task-search"
            onInput={(e) => props.onQuery(e.currentTarget.value)}
            placeholder={tk(t, "toolbar.placeholder")}
            class="h-9 w-full min-w-0 rounded-md border border-input bg-background pl-8 pr-9 text-sm text-foreground outline-none! placeholder:text-muted-foreground focus-visible:ring-[1.5px] focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
          />
          <Show when={props.query}>
            <button
              type="button"
              aria-label={tk(t, "toolbar.clear")}
              class="absolute right-0 grid size-9 place-items-center rounded-md bg-transparent text-muted-foreground hover:text-foreground"
              onClick={() => props.onQuery("")}
            >
              <TbX class="size-4" aria-hidden="true" />
            </button>
          </Show>
        </label>
        <KindMenu {...props} />
        <div class="ml-auto flex items-center gap-1.5">
          <DropdownMenu placement="bottom-end">
            <DropdownMenuTrigger
              as={Button}
              variant="outline"
              class="h-9 min-w-0 gap-1.5 px-3"
              data-testid="sort-trigger"
            >
              <TbArrowsSort
                class="hidden size-4 shrink-0 sm:block"
                aria-hidden="true"
              />
              <span class="truncate">
                <span class="hidden text-muted-foreground lg:inline">
                  {tk(t, "toolbar.sort")}
                </span>
                {sortText(t, props.sortKey, "label")}
                <span class="hidden text-muted-foreground md:inline">
                  {" · "}
                  {dirText()}
                </span>
              </span>
              <TbChevronDown
                class="size-4 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
            </DropdownMenuTrigger>
            <DropdownMenuContent class="min-w-56">
              <SortMenuItems
                options={SORT_KEYS.map((k) => ({
                  key: k.key,
                  label: sortText(t, k.key, "label"),
                }))}
                value={props.sortKey}
                reverse={props.desc}
                labels={{
                  by: tk(t, "toolbar.sort_by"),
                  asc: sortText(t, props.sortKey, "asc"),
                  desc: sortText(t, props.sortKey, "desc"),
                }}
                onChange={(key, reverse) =>
                  props.onSort(isSortKey(key) ? key : props.sortKey, reverse)
                }
              />
            </DropdownMenuContent>
          </DropdownMenu>
          {/* the direction, always seen: an up / down arrow, and below md
              (where the sort button has no room for it) its words too */}
          <Button
            variant="outline"
            class="h-9 shrink-0 gap-1 px-2.5"
            data-testid="sort-dir"
            aria-label={tk(t, "toolbar.dir_label", { dir: dirText() })}
            onClick={() => props.onSort(props.sortKey, !props.desc)}
          >
            <Dynamic
              component={props.desc ? TbArrowDown : TbArrowUp}
              class="size-4 shrink-0"
              aria-hidden="true"
            />
            <span
              class="whitespace-nowrap md:hidden"
              data-testid="sort-dir-text"
            >
              {sortText(
                t,
                props.sortKey,
                props.desc ? "short_desc" : "short_asc",
              )}
            </span>
          </Button>
          {/* a verb for what a press does, never the mode it is in: paused,
              it offers the way back, in the colour of an action */}
          <Button
            variant="outline"
            class={cn(
              "h-9 shrink-0 gap-1.5 whitespace-nowrap px-3",
              props.paused &&
                "border-primary/60 text-primary hover:bg-primary/10 hover:text-primary",
            )}
            data-testid="freeze-toggle"
            aria-pressed={props.paused}
            onClick={() => props.onTogglePause()}
          >
            <Dynamic
              component={props.paused ? TbPlayerPlay : TbPlayerPause}
              class="size-4"
              aria-hidden="true"
            />
            <Show when={!props.paused} fallback={tk(t, "toolbar.resume")}>
              <span class="hidden sm:inline">{tk(t, "toolbar.pause")}</span>
              <span class="sm:hidden">{tk(t, "toolbar.pause_short")}</span>
            </Show>
          </Button>
        </div>
      </div>
      <KindChips {...props} />
    </div>
  )
}
