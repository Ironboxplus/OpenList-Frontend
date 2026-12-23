// P1-15: the file menu opened only over `.viselect-item`s, which the
// waterfall's cards (and the media list's rows) are not: their right click
// opened nothing. The menu now opens for any row that claims the click.
import { cleanup, fireEvent, render, waitFor } from "@solidjs/testing-library"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { JSX } from "solid-js"

const h = vi.hoisted(() => ({ selected: [] as number[] }))

vi.mock("~/hooks", () => ({
  useT: () => (k: string) => k,
  useLink: () => ({ previewLink: () => "https://x/p" }),
  useUtil: () => ({ isHide: () => false }),
  usePath: () => ({ refresh: () => {} }),
}))
vi.mock("~/components", () => ({
  CenterLoading: () => null,
  ImageWithError: () => <img alt="" />,
  LinkWithPush: (p: JSX.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...p} />
  ),
}))
vi.mock("~/features/viewer/state", () => ({ openListed: () => {} }))
vi.mock("~/utils/icon", () => ({ getIconByObj: () => () => null }))
vi.mock("~/store", () => ({
  getMainColor: () => "#1890ff",
  local: {},
  objStore: {
    objs: [
      { name: "a.jpg", type: 5, is_dir: false, thumb: "", selected: false },
      { name: "b.jpg", type: 5, is_dir: false, thumb: "", selected: false },
    ],
  },
  selectIndex: (i: number) => h.selected.push(i),
  smartCountMsg: () => "",
  checkboxOpen: () => false,
  haveSelected: () => true,
  oneChecked: () => false,
  selectAll: () => {},
  selectedObjs: () => [],
}))

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from "~/components/ui/context-menu"
import { keepRowMenu } from "~/features/files/menu-target"
import Masonry from "../Masonry"

afterEach(() => {
  cleanup()
  h.selected.length = 0
})

// The file menu as FileContextMenu wraps the list, with the same trigger.
const mount = () =>
  render(() => (
    <ContextMenu>
      <ContextMenuTrigger as="div" onContextMenu={keepRowMenu}>
        <div data-testid="blank" />
        <Masonry images={[]} />
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem>open</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ))

describe("the waterfall's right-click menu", () => {
  it("opens over a card, for that card", async () => {
    const { container } = mount()
    const card = container.querySelector('[data-row-name="b.jpg"]')!
    expect(card.closest(".viselect-item")).toBeNull()
    fireEvent.contextMenu(card)
    expect(h.selected).toEqual([1])
    await waitFor(() =>
      expect(document.querySelector("[role=menu]")).not.toBeNull(),
    )
  })

  it("does not open over a blank spot, nor the browser's", () => {
    const { getByTestId } = mount()
    const ev = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    })
    getByTestId("blank").dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
    expect(document.querySelector("[role=menu]")).toBeNull()
  })

  it("is claimed once: a card's click does not open it later on a blank spot", async () => {
    const { container, getByTestId } = mount()
    fireEvent.contextMenu(container.querySelector('[data-row-name="a.jpg"]')!)
    await waitFor(() =>
      expect(document.querySelector("[role=menu]")).not.toBeNull(),
    )
    const ev = new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
    })
    getByTestId("blank").dispatchEvent(ev)
    expect(ev.defaultPrevented).toBe(true)
  })
})
