// P1-14: a base path with a pattern character crashed the search (it was read
// as a regular expression), and a picked result left the dialog open.
import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { SearchNode } from "~/types"

vi.mock("~/hooks", () => ({
  useFetch: () => [() => false, vi.fn()],
  usePath: () => ({ setPathAs: () => {} }),
  useRouter: () => ({ pathname: () => "/" }),
  useT: () => (k: string) => k,
}))
vi.mock("~/components", () => ({
  LinkWithBase: (p: Record<string, unknown>) => (
    <a
      href={p.href as string}
      data-search-result
      onClick={(e) => {
        e.preventDefault()
        ;(p.onClick as (e: MouseEvent) => void)?.(e)
      }}
    >
      {p.children as never}
    </a>
  ),
  Paginator: () => null,
  // the file-type icon map (utils/icon) reads these when it loads
  VscodeIconsFileTypeAi2: () => null,
  VscodeIconsFileTypePhotoshop2: () => null,
}))

import { SearchResult, stripBase } from "../Search"

afterEach(cleanup)

describe("stripBase", () => {
  it("cuts the base as text, whatever characters it has", () => {
    expect(stripBase("/c++ (2024)/a", "/c++ (2024)")).toBe("/a")
    expect(stripBase("/[x]", "/[x]")).toBe("/")
    expect(stripBase("/a.b/c", "/a.b/")).toBe("/c")
  })
  it("only at a folder boundary, and not without a base", () => {
    expect(stripBase("/ab/c", "/a")).toBe("/ab/c")
    expect(stripBase("/x/y", "")).toBe("/x/y")
    expect(stripBase("/x/y", undefined)).toBe("/x/y")
    expect(stripBase("/x/y", "/")).toBe("/x/y")
  })
})

describe("a search result", () => {
  it("closes the dialog when it is picked", () => {
    const picked = vi.fn()
    const node = {
      name: "a.txt",
      parent: "/docs",
      is_dir: false,
      size: 3,
      path: "/docs/a.txt",
    } as unknown as SearchNode
    const { container } = render(() => (
      <SearchResult node={node} keywords="a" onPick={picked} />
    ))
    fireEvent.click(container.querySelector("[data-search-result]")!)
    expect(picked).toHaveBeenCalledTimes(1)
  })
})
