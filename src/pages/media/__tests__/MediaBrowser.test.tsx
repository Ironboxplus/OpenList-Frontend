// P1-8: below 1100px a click on a list row selected it for a detail panel
// that is not shown (nothing happened); a page's late favourites overwrote the
// next page's; every keystroke in search asked the server and added a history
// entry.
import { cleanup, fireEvent, render } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { MediaItem } from "~/types"

type UserData = {
  code: number
  data: { item_id: number; is_favorite: boolean }[]
}

const h = vi.hoisted(() => ({
  setParams: [] as { params: Record<string, unknown>; replace?: boolean }[],
  list: [] as Record<string, unknown>[],
  userData: [] as { ids: number[]; resolve: (r: UserData) => void }[],
}))

vi.mock("@solidjs/router", async () => {
  const { createSignal } = await import("solid-js")
  const [params, setParams] = createSignal<Record<string, string | undefined>>(
    {},
  )
  return {
    useSearchParams: () => [
      new Proxy({} as Record<string, string | undefined>, {
        get: (_, k) => params()[k as string],
      }),
      (p: Record<string, string | undefined>, o?: { replace?: boolean }) => {
        h.setParams.push({ params: p, replace: o?.replace })
        setParams({ ...params(), ...p })
      },
    ],
  }
})

const item = (id: number) =>
  ({ id, title: `item ${id}`, file_name: `${id}.mkv` }) as unknown as MediaItem

vi.mock("~/utils/media_api", () => ({
  getMediaList: (q: Record<string, unknown>) => {
    h.list.push(q)
    const page = (q.page as number) ?? 1
    const content = Array.from({ length: 40 }, (_, i) =>
      item((page - 1) * 40 + i + 1),
    )
    return Promise.resolve({ code: 200, data: { content, total: 80 } })
  },
  getMediaFavorites: () =>
    Promise.resolve({ code: 200, data: { content: [], total: 0 } }),
  getMediaFolders: () => Promise.resolve({ code: 200, data: [] }),
  getMediaScanPaths: () => Promise.resolve({ code: 200, data: [] }),
  getMediaUserData: (ids: number[]) =>
    new Promise<UserData>((resolve) => h.userData.push({ ids, resolve })),
  setMediaFavorite: () => Promise.resolve({ code: 200 }),
}))
vi.mock("~/hooks", () => ({ useT: () => (k: string) => k }))
vi.mock("~/features/transfers/service", () => ({
  downloadsJustScanned: () => false,
}))
vi.mock("~/features/media/scan-support", () => ({
  scansDownloads: () => false,
}))
vi.mock("../MediaItemDetail", () => ({
  MediaItemDetail: () => <div data-testid="detail" />,
}))

import { MediaBrowser, SEARCH_DEBOUNCE_MS } from "../MediaBrowser"

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}
const narrow = (matches: boolean) =>
  vi.stubGlobal(
    "matchMedia",
    vi.fn(() => ({
      matches,
      addEventListener: () => {},
      removeEventListener: () => {},
    })),
  )

const mount = (onItemClick = vi.fn()) =>
  render(() => (
    <MediaBrowser
      mediaType="video"
      onItemClick={onItemClick}
      renderCard={(i) => <span data-card={i.id}>{i.id}</span>}
      renderListRow={(i) => <span data-row={i.id}>{i.id}</span>}
      enableFavorites
    />
  ))

beforeEach(() => {
  h.setParams.length = 0
  h.list.length = 0
  h.userData.length = 0
  localStorage.clear()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe("MediaBrowser list view", () => {
  it("opens the item on a click when there is no room for the detail panel", async () => {
    narrow(false)
    localStorage.setItem("media-view-mode-video", "list")
    const open = vi.fn()
    const { container } = mount(open)
    await flush()
    const row = container.querySelector<HTMLElement>("[data-media-row]")!
    fireEvent.click(row)
    expect(open).toHaveBeenCalledTimes(1)
    expect(open.mock.calls[0][0].id).toBe(1)
  })

  it("selects on a click, opens on a double click, when the panel shows", async () => {
    narrow(true)
    localStorage.setItem("media-view-mode-video", "list")
    const open = vi.fn()
    const { container } = mount(open)
    await flush()
    const rows = container.querySelectorAll<HTMLElement>("[data-media-row]")
    fireEvent.click(rows[1])
    expect(open).not.toHaveBeenCalled()
    fireEvent.dblClick(rows[1])
    expect(open).toHaveBeenCalledTimes(1)
  })
})

describe("MediaBrowser favourites", () => {
  it("keeps the shown page's favourites when the previous page's answer comes late", async () => {
    narrow(true)
    const { container, getByText } = mount()
    await flush()
    expect(h.userData).toHaveLength(1)
    fireEvent.click(getByText("media.browser.next_page"))
    await flush()
    expect(h.userData).toHaveLength(2)
    // page 2 answers first: item 41 is a favourite
    h.userData[1].resolve({
      code: 200,
      data: [{ item_id: 41, is_favorite: true }],
    })
    await flush()
    // then page 1's answer arrives
    h.userData[0].resolve({
      code: 200,
      data: [{ item_id: 1, is_favorite: true }],
    })
    await flush()
    const star = container
      .querySelector('[data-card="41"]')!
      .closest("div")!
      .querySelector("[data-favorite-toggle]")
    expect(star?.getAttribute("aria-label")).toBe("media.detail.unfavorite")
  })
})

describe("MediaBrowser search", () => {
  it("asks once when typing settles, without a history entry", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    narrow(true)
    const { container } = mount()
    await vi.advanceTimersByTimeAsync(0)
    const asked = h.list.length
    const box = container.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!
    for (const v of ["a", "ab", "abc"]) {
      box.value = v
      fireEvent.input(box)
    }
    await vi.advanceTimersByTimeAsync(SEARCH_DEBOUNCE_MS - 1)
    expect(h.list.length).toBe(asked)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.list.length).toBe(asked + 1)
    expect(h.list.at(-1)!.keyword).toBe("abc")
    // on page 1 the URL had nothing to change; no entry was pushed
    expect(h.setParams.filter((c) => !c.replace)).toEqual([])
  })
})

describe("MediaBrowser: back to page 1 (P2-10)", () => {
  it("a filter or another way to browse replaces the page in the URL; paging pushes it", async () => {
    narrow(true)
    const { getByText } = mount()
    await flush()
    // the pager: a step the user can go back from
    fireEvent.click(getByText("media.browser.next_page"))
    await flush()
    expect(h.setParams.at(-1)).toEqual({
      params: { page: "2" },
      replace: false,
    })
    // another way to browse starts over at page 1 without an entry
    fireEvent.click(getByText("media.browser.folders"))
    await flush()
    expect(h.setParams.at(-1)).toEqual({
      params: { page: undefined },
      replace: true,
    })
    expect(h.setParams.filter((c) => !c.replace)).toHaveLength(1)
  })
})
