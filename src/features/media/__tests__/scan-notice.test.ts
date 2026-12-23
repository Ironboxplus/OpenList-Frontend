// P1-5 (AUDIT_2026-12-23): "Scan this folder" shows a persistent "Adding…"
// toast while it follows the scan. Every way it can stop following (the polls
// keep failing, the server forgot the job, a poll throws) takes that toast
// away; before, each of them left it on screen for good.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { show, dismiss, startFolderScan, mediaScanJobs } = vi.hoisted(() => ({
  show: vi.fn(() => 7),
  dismiss: vi.fn(),
  startFolderScan: vi.fn(),
  mediaScanJobs: vi.fn(),
}))
vi.mock("~/components/ui/toast", () => ({ toast: { show, dismiss } }))
vi.mock("~/hooks/useT", () => ({ useT: () => (k: string) => k }))
vi.mock("~/utils/notify", () => ({ notify: { error: vi.fn() } }))
vi.mock("../client", () => ({ startFolderScan, mediaScanJobs }))
vi.mock("../scan-actions", () => ({
  canOpenScanItem: () => false,
  correctScanItem: vi.fn(),
  openScanItem: vi.fn(),
}))

import { scanThisFolder } from "../scan-notice"

const job = (state: string, id = "j1") => ({
  id,
  media_type: "video",
  path: "/lib/a",
  state,
  attempt: 1,
  items: [],
  created_at: "2026-12-23T00:00:00Z",
})

beforeEach(() => {
  vi.useFakeTimers()
  show.mockClear()
  dismiss.mockClear()
})
afterEach(() => vi.useRealTimers())

const run = async () => {
  const p = scanThisFolder("/lib/a")
  await vi.runAllTimersAsync()
  await p.catch(() => {})
}

describe("Scan this folder: the Adding toast", () => {
  it("goes when the polls keep failing", async () => {
    startFolderScan.mockResolvedValue({ ok: true, data: job("running", "f1") })
    mediaScanJobs.mockResolvedValue({ ok: false })
    await run()
    expect(show).toHaveBeenCalledTimes(1)
    expect(dismiss).toHaveBeenCalledWith(7)
  })

  it("goes when the server no longer knows the job", async () => {
    startFolderScan.mockResolvedValue({ ok: true, data: job("running", "f2") })
    mediaScanJobs.mockResolvedValue({ ok: true, data: { jobs: [] } })
    await run()
    expect(dismiss).toHaveBeenCalledWith(7)
  })

  it("goes when a poll throws", async () => {
    startFolderScan.mockResolvedValue({ ok: true, data: job("running", "f3") })
    mediaScanJobs.mockRejectedValue(new Error("gone"))
    await run()
    expect(dismiss).toHaveBeenCalledWith(7)
  })

  it("nothing escapes when the start or a poll throws (the menu fires and forgets)", async () => {
    startFolderScan.mockRejectedValueOnce(new Error("offline"))
    await expect(scanThisFolder("/lib/a")).resolves.toBeUndefined()
    expect(show).not.toHaveBeenCalled()
    startFolderScan.mockResolvedValue({ ok: true, data: job("running", "f5") })
    mediaScanJobs.mockRejectedValue(new Error("gone"))
    const p = scanThisFolder("/lib/a")
    await vi.runAllTimersAsync()
    await expect(p).resolves.toBeUndefined()
    expect(dismiss).toHaveBeenCalledWith(7)
  })

  it("a scan that ends tells its outcome in place of Adding", async () => {
    startFolderScan.mockResolvedValue({ ok: true, data: job("running", "f4") })
    mediaScanJobs.mockResolvedValue({
      ok: true,
      data: {
        jobs: [{ ...job("done", "f4"), ended_at: "2026-12-23T00:01:00Z" }],
      },
    })
    await run()
    // Adding, then the outcome; Adding is taken away once
    expect(show).toHaveBeenCalledTimes(2)
    expect(dismiss).toHaveBeenCalledTimes(1)
  })
})
