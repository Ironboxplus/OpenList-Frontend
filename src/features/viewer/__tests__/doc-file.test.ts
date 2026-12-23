// P1-9: the viewer's file in objStore, and the folder's given back.
import { describe, expect, it, vi } from "vitest"
import type { Obj } from "~/types"
import { createDocFile, type DocFileDeps, type Shown } from "../doc-file"

const obj = (name: string) => ({ name, is_dir: false }) as Obj

const harness = (fetch: DocFileDeps["fetch"]) => {
  const store: Shown & { listed: string } = {
    obj: obj("folder-a"),
    raw_url: "",
    related: [],
    listed: "/a",
  }
  const deps: DocFileDeps = {
    read: () => store,
    write: vi.fn((v: Shown) => Object.assign(store, v)),
    setShown: vi.fn(),
    row: (p) => obj(p.split("/").pop()!),
    fetch,
    loaded: vi.fn(),
    failed: vi.fn(),
  }
  return { store, deps, show: createDocFile(deps) }
}

const ok = (name: string) =>
  Promise.resolve({
    code: 200,
    message: "",
    data: { ...obj(name), raw_url: `https://x/${name}`, related: [] },
  })

describe("the document viewer's file in objStore", () => {
  it("puts the file in, and the folder's back when it closes", async () => {
    const { store, deps, show } = harness((p) => ok(p.split("/").pop()!))
    await show("/a/readme.md")
    expect(store.obj.name).toBe("readme.md")
    expect(store.raw_url).toBe("https://x/readme.md")
    expect(deps.loaded).toHaveBeenLastCalledWith("/a/readme.md")
    await show(undefined)
    expect(store.obj.name).toBe("folder-a")
    expect(deps.setShown).toHaveBeenLastCalledWith(false)
  })

  it("does not put the first folder back over another folder listed meanwhile", async () => {
    const { store, show } = harness((p) => ok(p.split("/").pop()!))
    await show("/a/readme.md")
    // Back to another folder: its listing is in place before the viewer closes
    Object.assign(store, { obj: obj("folder-b"), listed: "/b", related: [] })
    await show(undefined)
    expect(store.obj.name).toBe("folder-b")
    expect(store.listed).toBe("/b")
  })

  it("says so when the file cannot be read, instead of waiting for ever", async () => {
    const { deps, show } = harness(() =>
      Promise.resolve({
        code: 500,
        message: "object not found",
        data: undefined as never,
      }),
    )
    await show("/a/gone.md")
    expect(deps.failed).toHaveBeenCalledWith("/a/gone.md", "object not found")
    expect(deps.loaded).not.toHaveBeenCalledWith("/a/gone.md")
  })

  it("says so when the request itself fails", async () => {
    const { deps, show } = harness(() => Promise.reject(new Error("offline")))
    await show("/a/x.md")
    expect(deps.failed).toHaveBeenCalledWith("/a/x.md", "offline")
  })

  it("lets a later file win over a slower earlier one", async () => {
    let first!: (v: Awaited<ReturnType<typeof ok>>) => void
    const { store, deps, show } = harness((p) =>
      p.endsWith("1.md")
        ? new Promise((r) => (first = r))
        : ok(p.split("/").pop()!),
    )
    const a = show("/a/1.md")
    await show("/a/2.md")
    first(await ok("1.md"))
    await a
    expect(store.obj.name).toBe("2.md")
    expect(deps.failed).not.toHaveBeenCalled()
  })
})
