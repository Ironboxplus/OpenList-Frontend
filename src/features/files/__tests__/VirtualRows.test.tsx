import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { createSignal, For } from "solid-js"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import { selectAllItems, initialSelection, toggleItem } from "../selection"
import { VirtualRows } from "../VirtualRows"

afterEach(cleanup)

beforeAll(() => {
  // jsdom has no layout; give the window a viewport and rows a height.
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
  Object.defineProperty(window, "innerHeight", {
    value: 800,
    configurable: true,
  })
  Object.defineProperty(window, "innerWidth", {
    value: 1200,
    configurable: true,
  })
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 44,
  })
})

const TOTAL = 1000

const List = () => {
  const [sel, setSel] = createSignal(initialSelection)
  return (
    <div>
      <button
        data-testid="all"
        onClick={() => setSel(selectAllItems(sel(), TOTAL))}
      >
        all
      </button>
      <output data-testid="count">{sel().selected.size}</output>
      <VirtualRows
        count={TOTAL}
        estimate={44}
        render={(i) => (
          <div
            class="viselect-item"
            data-row={i}
            data-selected={sel().selected.has(i)}
            onClick={() => setSel(toggleItem(sel(), i))}
          >
            row {i}
          </div>
        )}
      />
    </div>
  )
}

describe("VirtualRows", () => {
  it("renders only the rows near the viewport for 1000 items", () => {
    const { container } = render(() => <List />)
    const rows = container.querySelectorAll("[data-row]")
    expect(rows.length).toBeGreaterThan(0)
    expect(rows.length).toBeLessThan(60)
  })

  it("select-all selects all 1000 items although only a few are rendered", async () => {
    const { container, getByTestId } = render(() => <List />)
    await fireEvent.click(getByTestId("all"))
    expect(getByTestId("count").textContent).toBe("1000")
    expect(container.querySelectorAll("[data-row]").length).toBeLessThan(60)
    const first = container.querySelector("[data-row]") as HTMLElement
    expect(first.dataset.selected).toBe("true")
  })

  it("reserves the full scroll height for the unrendered rows", () => {
    const { container } = render(() => <List />)
    const box = container.querySelector("[data-virtual-rows]") as HTMLElement
    expect(parseInt(box.style.height, 10)).toBeGreaterThanOrEqual(TOTAL * 44)
  })

  it("lists rows for a short list in full", () => {
    const { container } = render(() => (
      <VirtualRows
        count={5}
        estimate={44}
        render={(i) => <For each={[i]}>{(n) => <p data-row={n}>{n}</p>}</For>}
      />
    ))
    expect(container.querySelectorAll("[data-row]").length).toBe(5)
  })
})

// P1-13: up and down moved by an item's own index, which in a grid is not a
// row: the focus went to the next item in the same row, and the list jumped.
describe("VirtualRows arrow keys", () => {
  const COLS = 3
  const Grid = (props: { count: number }) => (
    <VirtualRows
      count={Math.ceil(props.count / COLS)}
      estimate={44}
      rowOf={(i) => Math.floor(i / COLS)}
      render={(row) => (
        <div class="flex">
          <For
            each={Array.from(
              { length: Math.min(COLS, props.count - row * COLS) },
              (_, k) => row * COLS + k,
            )}
          >
            {(i) => (
              <div
                class="viselect-item"
                tabIndex={0}
                data-index={i}
                data-item={i}
              >
                {i}
              </div>
            )}
          </For>
        </div>
      )}
    />
  )
  const item = (c: Element, i: number) =>
    c.querySelector<HTMLElement>(`[data-item="${i}"]`)!

  it("moves to the same place in the row below and above", () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb)
      return frames.length
    })
    vi.stubGlobal("cancelAnimationFrame", () => {})
    const flush = () => {
      for (let n = 0; n < 5 && frames.length; n++)
        for (const f of frames.splice(0)) f(0)
    }
    vi.spyOn(window, "scrollTo").mockImplementation(() => {})
    try {
      const { container } = render(() => <Grid count={30} />)
      item(container, 4).focus()
      fireEvent.keyDown(item(container, 4), { key: "ArrowDown" })
      flush()
      expect(document.activeElement).toBe(item(container, 7))
      fireEvent.keyDown(item(container, 7), { key: "ArrowUp" })
      flush()
      expect(document.activeElement).toBe(item(container, 4))
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })

  it("lands on the last item of a shorter last row", () => {
    const frames: FrameRequestCallback[] = []
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb)
      return frames.length
    })
    vi.stubGlobal("cancelAnimationFrame", () => {})
    const flush = () => {
      for (let n = 0; n < 5 && frames.length; n++)
        for (const f of frames.splice(0)) f(0)
    }
    vi.spyOn(window, "scrollTo").mockImplementation(() => {})
    try {
      // rows: 0-2, 3-5, 6
      const { container } = render(() => <Grid count={7} />)
      item(container, 5).focus()
      fireEvent.keyDown(item(container, 5), { key: "ArrowDown" })
      flush()
      expect(document.activeElement).toBe(item(container, 6))
      // nothing below the last row
      fireEvent.keyDown(item(container, 6), { key: "ArrowDown" })
      flush()
      expect(document.activeElement).toBe(item(container, 6))
    } finally {
      vi.unstubAllGlobals()
      vi.restoreAllMocks()
    }
  })
})
