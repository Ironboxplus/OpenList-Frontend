import { afterEach, describe, expect, it, vi } from "vitest"

// what the server answers to GET /admin/setting/get?key=media_scan_on_download
const answer = vi.fn()
vi.mock("~/platform/api/client", () => ({
  api: (...a: unknown[]) => answer(...a),
  // as the real one: the business code inside an HTTP 200, else the status
  legacyCode: (e: {
    details?: { businessCode?: number }
    httpStatus?: number
  }) => e.details?.businessCode ?? e.httpStatus ?? 0,
}))
const sessionEnds: (() => void)[] = []
vi.mock("~/store/session", () => ({
  onSessionEnd: (fn: () => void) => {
    sessionEnds.push(fn)
    return () => {}
  },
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
      // OP GetSetting: an unknown key is a business 400 inside an HTTP 200
      error: {
        category: "validation",
        message: "setting not found",
        httpStatus: 200,
        details: { businessCode: 400 },
      },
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

  // P1-5 (AUDIT_2026-12-23): only "no such setting" (400) or "no such route"
  // (404) is an older server. A failure that may pass is asked again a while
  // later, never taken as "none" for the life of the page.
  const passing: [string, unknown][] = [
    ["no answer", { category: "network", message: "offline" }],
    ["a 401", { category: "auth", message: "expired", httpStatus: 401 }],
    ["a 403", { category: "permission", message: "no", httpStatus: 403 }],
    ["a 500", { category: "internal", message: "boom", httpStatus: 500 }],
    [
      "a business 500",
      {
        category: "internal",
        message: "db",
        httpStatus: 200,
        details: { businessCode: 500 },
      },
    ],
  ]
  for (const [what, error] of passing) {
    it(`${what} is not "none": asked again after a while`, async () => {
      let now = 1_000_000
      const clock = vi.spyOn(Date, "now").mockImplementation(() => now)
      try {
        answer.mockResolvedValueOnce({ ok: false, error })
        answer.mockResolvedValueOnce({ ok: true, data: { value: "true" } })
        const m = await load()
        m.mediaScanSupport()
        await settle()
        expect(m.mediaScanSupport()).toBe("unknown")
        // not at once: every read of it would be a request
        expect(answer).toHaveBeenCalledTimes(1)
        now += m.SCAN_SUPPORT_RETRY_MS
        m.mediaScanSupport()
        await settle()
        expect(m.mediaScanSupport()).toBe("on")
        expect(answer).toHaveBeenCalledTimes(2)
      } finally {
        clock.mockRestore()
      }
    })
  }

  it("a route the server does not have (404) is an older server", async () => {
    answer.mockResolvedValue({
      ok: false,
      error: { category: "validation", message: "not found", httpStatus: 404 },
    })
    const m = await load()
    m.mediaScanSupport()
    await settle()
    expect(m.mediaScanSupport()).toBe("none")
  })

  // P0-2: what the server can do is asked again for the next user
  it("the answer is forgotten when the session ends", async () => {
    answer.mockResolvedValue({ ok: true, data: { value: "true" } })
    sessionEnds.length = 0
    const m = await load()
    m.mediaScanSupport()
    await settle()
    expect(m.mediaScanSupport()).toBe("on")
    for (const fn of sessionEnds) fn()
    expect(answer).toHaveBeenCalledTimes(1)
    m.mediaScanSupport()
    await settle()
    expect(answer).toHaveBeenCalledTimes(2)
  })
})
