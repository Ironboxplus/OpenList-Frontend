import { createComputed, createRoot } from "solid-js"
import { describe, expect, it, vi } from "vitest"

const fsList = vi.fn()
vi.mock("~/utils", async (orig) => ({
  ...(await orig<typeof import("~/utils")>()),
  fsList: (...a: unknown[]) => fsList(...a),
  fsGet: vi.fn(),
}))
vi.mock("../useRouter", () => ({
  useRouter: () => ({
    pathname: () => "/a",
    to: vi.fn(),
    searchParams: {},
    isShare: () => false,
  }),
}))

import { ObjStore, pageOf, State } from "~/store"
import { Obj, ObjType } from "~/types"
import { usePath } from "../usePath"

// 115's offline download: a folder named like the video, holding one file of
// the same name (txcloud 云下载, 12-02). The address of the folder must read as
// the folder at every step of listing it: read as "a file of the folder on
// screen" for one moment, the page turns to the parent, which lists the parent,
// which turns it back, and so on (the page hung, the title flickering).
const NAME = "X 2026 2160p.mkv"
const folder = { name: NAME, type: ObjType.FOLDER, is_dir: true } as Obj
const file = { name: NAME, type: ObjType.VIDEO, is_dir: false } as Obj

describe("a folder named like its only file", () => {
  it("stays its own page while it is listed", async () => {
    ObjStore.setState(State.Folder)
    ObjStore.set({ listed: "/a", objs: [folder] })
    fsList.mockResolvedValue({
      code: 200,
      data: {
        content: [file],
        total: 1,
        readme: "",
        header: "",
        write: false,
        provider: "115 Cloud",
      },
    })
    const pages: string[] = []
    const dispose = createRoot((d) => {
      // every value the router's pathname would take for this address
      createComputed(() => pages.push(pageOf(`/a/${NAME}`)))
      return d
    })
    try {
      const { handleFolder } = usePath()
      await handleFolder(`/a/${NAME}`)
    } finally {
      dispose()
    }
    expect(pages.filter((p) => p !== `/a/${NAME}`)).toEqual([])
  })
})
