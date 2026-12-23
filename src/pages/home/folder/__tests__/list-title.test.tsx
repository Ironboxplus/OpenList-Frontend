// P1-11: the list header saved the last folder's sort under the next folder
// as soon as the address changed, and kept the layout (columns or chips) of
// the first folder it was made for.
import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { createSignal } from "solid-js"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  path: undefined as unknown as () => string,
}))
vi.mock("~/hooks", () => ({
  useT: () => (k: string) => k,
  useRouter: () => ({ pathname: () => h.path() }),
  // read when Markdown.tsx loads (List reaches it through the previews)
  useCDN: () => ({}),
}))

import { ListTitle } from "../List"

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe("the list header's sort", () => {
  it("does not save a folder's sort under the next folder", () => {
    const [path, setPath] = createSignal("/a")
    h.path = path
    const sorted = vi.fn()
    render(() => (
      <ListTitle sortCallback={sorted} initialOrder="size" initialReverse />
    ))
    setPath("/b")
    expect(localStorage.getItem("dir_sort_/b")).toBeNull()
    expect(sorted).not.toHaveBeenCalled()
  })

  it("saves what the user picks, for the folder shown", () => {
    const [path] = createSignal("/a")
    h.path = path
    const sorted = vi.fn()
    const { getByText } = render(() => <ListTitle sortCallback={sorted} />)
    fireEvent.click(getByText("home.obj.size"))
    expect(sorted).toHaveBeenLastCalledWith("size", false)
    expect(JSON.parse(localStorage.getItem("dir_sort_/a")!)).toEqual({
      orderBy: "size",
      reverse: false,
    })
    fireEvent.click(getByText("home.obj.size"))
    expect(sorted).toHaveBeenLastCalledWith("size", true)
  })
})

describe("the list header's layout", () => {
  it("follows the rows of the folder shown", () => {
    const [path] = createSignal("/a")
    h.path = path
    const [compact, setCompact] = createSignal(false)
    const { container } = render(() => (
      <ListTitle sortCallback={() => {}} compact={compact()} />
    ))
    expect(container.querySelector(".title-compact")).toBeNull()
    setCompact(true)
    expect(container.querySelector(".title-compact")).not.toBeNull()
    setCompact(false)
    expect(container.querySelector(".title-compact")).toBeNull()
  })
})
