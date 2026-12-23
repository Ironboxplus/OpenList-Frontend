// P0-6 (AUDIT_2026-12-23): the multipart upload. A rapid upload that finishes
// the session while chunks are going must end as a success (it was reported
// failed: completing the reaped session answered 404), and a server that stops
// answering while it finishes the file must end the upload with an error, not
// be polled for ever. A cancel stops it wherever it is.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { post, put, get } = vi.hoisted(() => ({
  post: vi.fn(),
  put: vi.fn(),
  get: vi.fn(),
}))
vi.mock("~/store", () => ({
  // 1 MiB chunks: the test file of 3 MiB takes the multipart path
  getSettingNumber: () => 1,
  password: () => "",
}))
vi.mock("~/utils", () => ({ r: { post, put, get } }))
vi.mock("../util", () => ({
  calculateHash: async () => ({ md5: "m", sha1: "s", sha256: "h" }),
}))
vi.mock("../stream", () => ({ StreamUpload: vi.fn(async () => undefined) }))

import { MAX_STATUS_MISSES, MultipartUpload } from "../multipart"

const MiB = 1024 * 1024
const file = () => new File([new Uint8Array(3 * MiB)], "a.bin")
const session = {
  upload_id: "u1",
  state: "receiving",
  attempt: 1,
  path: "/d/a.bin",
  size: 3 * MiB,
  chunk_size: MiB,
  total_chunks: 3,
  received: [],
  received_bytes: 0,
  frontier: 0,
  storage_progress: 0,
}
const ok = (data: unknown) => ({ code: 200, message: "success", data })
// what request.ts makes of a request that never got an answer: no `data`
const noAnswer = {
  code: undefined,
  message: "Network Error",
  transport: "network",
}

const run = (signal?: AbortSignal) => {
  const setUpload = vi.fn()
  let outcome: string | undefined
  const p = MultipartUpload(
    "/d/a.bin",
    file(),
    setUpload,
    false,
    false,
    false,
    undefined,
    { signal },
  ).then(
    () => (outcome = "ok"),
    (e: Error) => (outcome = e.message),
  )
  return { p, setUpload, outcome: () => outcome }
}

beforeEach(() => {
  vi.useFakeTimers()
  post.mockReset()
  put.mockReset()
  get.mockReset()
})
afterEach(() => vi.useRealTimers())

describe("multipart upload", () => {
  it("a rapid upload that completes the session mid-way is a success, not a 404", async () => {
    post.mockImplementation(async (url: string) =>
      url === "/fs/multipart/init"
        ? ok(session)
        : { code: 404, message: "upload session not found", data: null },
    )
    put.mockResolvedValue(ok({ ...session, state: "completed" }))
    const u = run()
    await vi.runAllTimersAsync()
    await u.p
    expect(u.outcome()).toBe("ok")
    expect(post.mock.calls.map((c) => c[0])).not.toContain(
      "/fs/multipart/complete",
    )
    expect(u.setUpload).toHaveBeenCalledWith("progress", 100)
  })

  it("a complete that answers 404 (the session was reaped) is a success", async () => {
    post.mockImplementation(async (url: string) =>
      url === "/fs/multipart/init"
        ? ok(session)
        : { code: 404, message: "upload session not found", data: null },
    )
    put.mockResolvedValue(ok(session))
    const u = run()
    await vi.runAllTimersAsync()
    await u.p
    expect(u.outcome()).toBe("ok")
  })

  it("a server that stops answering while it finishes ends the upload (it was polled for ever)", async () => {
    post.mockImplementation(async (url: string) =>
      url === "/fs/multipart/init" ? ok(session) : noAnswer,
    )
    put.mockResolvedValue(ok(session))
    get.mockResolvedValue(noAnswer)
    const u = run()
    await vi.advanceTimersByTimeAsync(2000 * (MAX_STATUS_MISSES + 5))
    expect(u.outcome()).toMatch(/lost contact/)
    expect(get.mock.calls.length).toBeLessThanOrEqual(MAX_STATUS_MISSES + 2)
  })

  it("a cancel while the server finishes stops it", async () => {
    post.mockImplementation(async (url: string) =>
      url === "/fs/multipart/init" ? ok(session) : noAnswer,
    )
    put.mockResolvedValue(ok(session))
    get.mockResolvedValue(noAnswer)
    const ctl = new AbortController()
    const u = run(ctl.signal)
    await vi.advanceTimersByTimeAsync(10_000)
    ctl.abort()
    await vi.advanceTimersByTimeAsync(10)
    expect(u.outcome()).toBe("canceled")
    const asked = get.mock.calls.length
    await vi.advanceTimersByTimeAsync(60_000)
    expect(get.mock.calls.length).toBe(asked)
  })
})
