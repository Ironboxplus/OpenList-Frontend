import {
  batch,
  createEffect,
  createMemo,
  createSignal,
  For,
  Show,
} from "solid-js"
import { AiOutlineArrowUp } from "solid-icons/ai"
import { useT, useRouter } from "~/hooks"
import {
  allChecked,
  checkboxOpen,
  countMsg,
  isIndeterminate,
  local,
  objStore,
  selectAll,
  selectedMsg,
  sortObjs,
  getPagination,
} from "~/store"
import { OrderBy } from "~/store"
import { Col, cols, ListItem } from "./ListItem"
import { MediaListItem } from "./MediaListItem"
import { shouldUseMediaRows } from "./row-layout"
import { useSelectWithMouse } from "./helper"
import { ItemCheckbox } from "./ItemCheckbox"
import { cn } from "~/utils/cn"
import { VirtualRows } from "~/features/files/VirtualRows"
import { rowEstimate, shouldVirtualize } from "~/features/files/virtualize"
import { phoneShell } from "~/features/shell/topbar-slot"
import { StoreObj } from "~/types"
import { loadSortState, saveSortState } from "./sort-state"

export const ListTitle = (props: {
  sortCallback: (orderBy: OrderBy, reverse?: boolean) => void
  disableCheckbox?: boolean
  initialOrder?: OrderBy
  initialReverse?: boolean
  /**
   * Media rows are a single flex line, so the percentage columns below would
   * label nothing. `compact` keeps the same sort state and handlers and only
   * changes how they are laid out — sorting is a header-only affordance, so
   * hiding the header would remove it entirely (REFACTOR_PLAN §7.13: one
   * behaviour, one implementation, differences at the outermost layer).
   */
  compact?: boolean
}) => {
  const t = useT()
  const { pathname } = useRouter()

  const [orderBy, setOrderBy] = createSignal<OrderBy | undefined>(
    props.initialOrder,
  )
  const [reverse, setReverse] = createSignal(props.initialReverse ?? false)

  // The header shows the folder's remembered sort (the folder applies it to
  // the listing, see ./saved-sort); none remembered, no column is marked.
  createEffect(() => {
    const order = props.initialOrder
    const rev = props.initialReverse ?? false
    batch(() => {
      setOrderBy(order)
      setReverse(rev)
    })
  })

  // Saved when the user sorts, for the folder shown then. An effect that
  // followed the path saved the last folder's sort under the next one as
  // soon as the address changed (P1-11).
  const sortBy = (order: OrderBy, rev: boolean) => {
    batch(() => {
      setOrderBy(order)
      setReverse(rev)
    })
    saveSortState(pathname(), { orderBy: order, reverse: rev })
    props.sortCallback(order, rev)
  }

  const onSort = (col: Col) => {
    if (col.name === orderBy()) sortBy(col.name as OrderBy, !reverse())
    else sortBy(col.name as OrderBy, false)
  }
  const itemProps = (col: Col) => ({
    class: cn(
      "cursor-pointer text-sm font-bold text-muted-foreground",
      col.align,
    ),
    onClick: () => onSort(col),
  })
  // Direction indicator on the active sort column: one up-arrow that rotates to a
  // down-arrow via a CSS transform transition (GPU-driven, can't throw — no JS
  // animation lib needed for a 180° flip). reverse=false → ascending (↑).
  const SortArrow = (p: { col: Col }) => (
    <Show when={p.col.name === orderBy()}>
      <div
        class="inline-flex items-center text-primary"
        style={{
          transition: "transform 0.18s ease",
          transform: reverse() ? "rotate(180deg)" : "rotate(0deg)",
        }}
      >
        <AiOutlineArrowUp size={14} />
      </div>
    </Show>
  )
  // Compact header: the selection controls stay on the left and the three sort
  // keys collapse into chips on the right, so they no longer pretend to be
  // column labels for a layout that has no columns.
  const SortChip = (p: { col: Col }) => (
    <div
      class={cn(
        "flex cursor-pointer items-center gap-x-0.5 rounded-sm px-1.5 py-0.5 text-xs font-medium",
        p.col.name === orderBy()
          ? "bg-primary/10 text-primary"
          : "bg-transparent text-muted-foreground hover:bg-accent",
      )}
      onClick={() => onSort(p.col)}
    >
      <p>{t(`home.obj.${p.col.name}`)}</p>
      <SortArrow col={p.col} />
    </div>
  )

  const compactTitle = () => (
    <div class="flex flex-row items-center w-full px-2 py-1 gap-x-2 title title-compact">
      <Show when={!props.disableCheckbox && checkboxOpen()}>
        <ItemCheckbox
          checked={allChecked()}
          indeterminate={isIndeterminate()}
          onChange={(on) => {
            selectAll(on)
          }}
        />
      </Show>
      <Show when={selectedMsg()}>
        <p class="text-xs text-muted-foreground">{selectedMsg()}</p>
      </Show>
      <div class="flex-1" />
      <SortChip col={cols[0]} />
      <SortChip col={cols[1]} />
      <SortChip col={cols[2]} />
    </div>
  )

  // `compact` follows the rows (media rows or not) of the folder shown; it
  // was read once, and the header kept the first folder's layout (P1-11)
  return (
    <Show
      when={props.compact}
      fallback={
        <div class="flex flex-row items-center w-full p-2 title">
          <div class={cn("flex items-center gap-x-1", cols[0].w)}>
            <Show when={!props.disableCheckbox && checkboxOpen()}>
              <ItemCheckbox
                checked={allChecked()}
                indeterminate={isIndeterminate()}
                onChange={(on) => {
                  selectAll(on)
                }}
              />
            </Show>
            {selectedMsg() ? (
              <p {...itemProps(cols[0])}>{selectedMsg()}</p>
            ) : (
              <>
                <p {...itemProps(cols[0])}>{t(`home.obj.${cols[0].name}`)}</p>
                <SortArrow col={cols[0]} />
              </>
            )}
          </div>
          <div
            class={cn(
              "flex cursor-pointer items-center justify-end gap-x-1",
              cols[1].w,
            )}
            onClick={() => onSort(cols[1])}
          >
            <p class="text-sm font-bold text-muted-foreground">
              {t(`home.obj.${cols[1].name}`)}
            </p>
            <SortArrow col={cols[1]} />
          </div>
          <div
            class={cn(
              "hidden cursor-pointer items-center justify-end gap-x-1 md:flex",
              cols[2].w,
            )}
            onClick={() => onSort(cols[2])}
          >
            <p class="text-sm font-bold text-muted-foreground">
              {t(`home.obj.${cols[2].name}`)}
            </p>
            <SortArrow col={cols[2]} />
          </div>
        </div>
      }
    >
      {compactTitle()}
    </Show>
  )
}

const ListLayout = () => {
  const { pathname } = useRouter()

  // The toolbar's sort menu writes the same state, so the header follows it.
  const saved = createMemo(() => loadSortState(pathname()))

  const { registerSelectContainer } = useSelectWithMouse()
  registerSelectContainer()

  // Media rows are chosen from the driver *and* the directory's actual contents —
  // see ./row-layout for why the provider alone isn't enough.
  const useMediaRows = createMemo(() =>
    shouldUseMediaRows(objStore.provider, objStore.objs),
  )

  // Long directories in "all" mode only render what is near the viewport.
  const pagerType = getPagination().type
  const virtual = createMemo(() =>
    shouldVirtualize(pagerType, objStore.objs.length),
  )
  const renderRow = (obj: StoreObj, index: number) => (
    <Show when={useMediaRows()} fallback={<ListItem obj={obj} index={index} />}>
      <MediaListItem obj={obj} index={index} />
    </Show>
  )

  // files dragged in: the folder's drop layer, in every layout (FilesArea)
  return (
    <div class="flex flex-col items-center w-full gap-y-1 list viselect-container">
      <ListTitle
        sortCallback={sortObjs}
        initialOrder={saved()?.orderBy as OrderBy | undefined}
        initialReverse={saved()?.reverse}
        compact={useMediaRows()}
      />
      <Show
        when={virtual()}
        fallback={
          <For each={objStore.objs}>{(obj, i) => renderRow(obj, i())}</For>
        }
      >
        <VirtualRows
          count={objStore.objs.length}
          estimate={rowEstimate(phoneShell(), useMediaRows())}
          gap={4}
          render={(i) => (
            <Show when={objStore.objs[i]} keyed>
              {(obj) => renderRow(obj, i)}
            </Show>
          )}
        />
      </Show>
      <Show when={local["show_count_msg"] === "visible"}>
        <p class="text-muted-foreground text-sm leading-5">{countMsg()}</p>
      </Show>
    </div>
  )
}

export default ListLayout
