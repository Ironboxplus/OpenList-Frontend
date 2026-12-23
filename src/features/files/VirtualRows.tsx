import { createWindowVirtualizer } from "@tanstack/solid-virtual"
import { createSignal, For, type JSX, onCleanup, onMount } from "solid-js"
import { setVirtualScroller } from "./scroll-to"

/**
 * Renders only the rows near the viewport of a very long list. The window is
 * the scroll container (like the rest of the app), so the list's offset from
 * the top of the document is tracked and handed to the virtualizer.
 *
 * Rows are absolutely positioned, which keeps the DOM small, but the data and
 * every selection operation stay in the store and work on all items.
 */
export const VirtualRows = (props: {
  count: number
  /** Initial height guess per row (px); real heights are measured. */
  estimate: number
  gap?: number
  render: (index: number) => JSX.Element
  /** Where an item's row is, when rows hold more or fewer than one item each. */
  rowOf?: (item: number) => number | undefined
  /** Called with the container so callers can read its width. */
  ref?: (el: HTMLDivElement) => void
}) => {
  let el!: HTMLDivElement
  const [margin, setMargin] = createSignal(0)
  const measureMargin = () =>
    setMargin(el.getBoundingClientRect().top + window.scrollY)

  const virtualizer = createWindowVirtualizer<HTMLDivElement>({
    get count() {
      return props.count
    },
    get estimateSize() {
      const e = props.estimate
      return () => e
    },
    get gap() {
      return props.gap ?? 0
    },
    get scrollMargin() {
      return margin()
    },
    overscan: 8,
  })

  onMount(() => {
    measureMargin()
    // Content above the list (README, announcement, status card) can change
    // height after first paint; the body size reflects that.
    const ro = new ResizeObserver(measureMargin)
    ro.observe(document.body)
    onCleanup(() => ro.disconnect())
    // Scroll by offset rather than virtualizer.scrollToIndex: callers retry
    // every frame while the page settles and need each call to actually move.
    setVirtualScroller((index) => {
      const target = virtualizer.getOffsetForIndex(
        props.rowOf?.(index) ?? index,
        "center",
      )
      if (target) window.scrollTo({ top: target[0] })
    })
    onCleanup(() => setVirtualScroller(undefined))
  })

  // Arrow keys move focus between rows; a row that is not mounted yet is
  // scrolled into existence first. Rows are counted as rows: an item's own
  // index (what a grid's items carry) is not a row, and moving by it jumped
  // across the grid (P1-13). Down from the second item of a row lands on the
  // second item of the next row, or its last when it is shorter.
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return
    const item = (e.target as HTMLElement).closest<HTMLElement>(
      ".viselect-item",
    )
    const rowEl = item?.closest<HTMLElement>("[data-virtual-row]")
    if (!item || !rowEl || !el.contains(rowEl)) return
    const itemsOf = (r: Element) =>
      [...r.querySelectorAll<HTMLElement>(".viselect-item")].filter(
        (x) => x.closest("[data-virtual-row]") === r,
      )
    const col = Math.max(0, itemsOf(rowEl).indexOf(item))
    const next =
      Number(rowEl.dataset.virtualRow) + (e.key === "ArrowDown" ? 1 : -1)
    if (next < 0 || next >= props.count) return
    e.preventDefault()
    virtualizer.scrollToIndex(next, { align: "auto" })
    let frames = 30
    const focus = () => {
      const r = el.querySelector<HTMLElement>(`[data-virtual-row="${next}"]`)
      const items = r ? itemsOf(r) : []
      const target = items[Math.min(col, items.length - 1)]
      if (target) target.focus()
      else if (frames-- > 0) requestAnimationFrame(focus)
    }
    requestAnimationFrame(focus)
  }

  return (
    <div
      ref={(node) => {
        el = node
        props.ref?.(node)
      }}
      data-virtual-rows
      style={{
        position: "relative",
        width: "100%",
        height: `${virtualizer.getTotalSize()}px`,
      }}
      onKeyDown={onKeyDown}
    >
      <For each={virtualizer.getVirtualItems()}>
        {(item) => (
          <div
            data-index={item.index}
            data-virtual-row={item.index}
            ref={(node) =>
              queueMicrotask(() => virtualizer.measureElement(node))
            }
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              width: "100%",
              transform: `translateY(${item.start - margin()}px)`,
            }}
          >
            {props.render(item.index)}
          </div>
        )}
      </For>
    </div>
  )
}
