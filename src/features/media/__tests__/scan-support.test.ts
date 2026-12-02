import { afterEach, describe, expect, it, vi } from "vitest"

// what the server answers to GET /admin/setting/get?key=media_scan_on_download
const answer = vi.fn()
vi.mock("~/platform/api/client", () => ({
  api: (...a: unknown[]) => answer(...a),
}))
vi.mock("~/store/user", () => ({ me: () => ({ id: 1, role: 2 }) }))
vi.mock("~/types", () => ({ UserMethods: { is_admin: () => true } }))

const load = async () => {
  vi.resetModules()
  return import("../scan-support")
}
const settle = () => new Promise((r) => setTimeout(r, 0))

afterEach(() => answer.mockReset())

describe("the incremental scan is offered only when the server has it", () => {
  it("an older server, which has no such setting: nothing is offered", async () => {
    answer.mockResolvedValue({
      ok: false,
      error: { category: "validation", message: "setting not found" },
    })
    const m = await load()
    expect(m.canScanFolders()).toBe(false) // not answered yet
    await settle()
    expect(m.mediaScanSupport()).toBe("none")
    expect(m.canScanFolders()).toBe(false)
    expect(m.scansDownloads()).toBe(false)
    expect(answer).toHaveBeenCalledTimes(1)
  })

  it("a server with the scan and downloads on: both", async () => {
    answer.mockResolvedValue({ ok: true, data: { value: "true" } })
    const m = await load()
    m.mediaScanSupport()
    await settle()
    expect(m.canScanFolders()).toBe(true)
    expect(m.scansDownloads()).toBe(true)
    expect(answer).toHaveBeenCalledTimes(1)
  })

  it("adding downloads switched off: the folder scan stays, the line about downloads goes", async () => {
    answer.mockResolvedValue({ ok: true, data: { value: "false" } })
    const m = await load()
    m.mediaScanSupport()
    await settle()
    expect(m.canScanFolders()).toBe(true)
    expect(m.scansDownloads()).toBe(false)
  })

  it("a server that did not answer is asked again", async () => {
    answer.mockResolvedValueOnce({
      ok: false,
      error: { category: "network", message: "offline" },
    })
    answer.mockResolvedValueOnce({ ok: true, data: { value: "true" } })
    const m = await load()
    m.mediaScanSupport()
    await settle()
    expect(m.mediaScanSupport()).toBe("unknown")
    await settle()
    expect(m.mediaScanSupport()).toBe("on")
    expect(answer).toHaveBeenCalledTimes(2)
  })
})
