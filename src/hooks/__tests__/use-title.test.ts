// A title that went (a preview closed) gives the page back to the titles it
// had taken over. It walked the indexes of its list instead of the ids in it,
// so the page's own title stayed frozen at the preview's.
import { createRoot, createSignal } from "solid-js"
import { describe, expect, it, vi } from "vitest"

vi.mock("~/store", () => ({ getSetting: () => "" }))
vi.mock("~/utils", () => ({ pathBase: () => "" }))
vi.mock("../useRouter", () => ({ useRouter: () => ({}) }))
vi.mock("../useT", () => ({ useT: () => (k: string) => k }))

import { useTitle } from "../useTitle"

describe("useTitle", () => {
  it("lets the page name itself again once a title over it is gone", () => {
    // one that came and went before, so the page's id is not "0"
    createRoot((d) => {
      useTitle("before")
      d()
    })
    const [page, setPage] = createSignal("folder")
    const disposePage = createRoot((d) => {
      useTitle(() => page())
      return d
    })
    expect(document.title).toBe("folder")
    const disposePreview = createRoot((d) => {
      useTitle(() => "song.flac")
      return d
    })
    expect(document.title).toBe("song.flac")
    disposePreview()
    setPage("other folder")
    expect(document.title).toBe("other folder")
    disposePage()
  })
})
