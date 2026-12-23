// P1-5: the direct upload (to the storage, past the server). A cancel while
// the server is asked where to send the file, or before a request goes out,
// sends nothing: before, the request was told to stop and then sent anyway.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const { post } = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock("~/utils", () => ({
  r: { post },
  pathDir: (p: string) => p.slice(0, p.lastIndexOf("/")) || "/",
}))

import { abortWith, HttpDirectUpload } from "../direct"

/** Every XMLHttpRequest made, and what was done with it. */
const made: FakeXhr[] = []
class FakeXhr extends EventTarget {
  upload = new EventTarget()
  status = 0
  opened?: [string, string]
  sent = false
  aborted = false
  headers: Record<string, string> = {}
  constructor() {
    super()
    made.push(this)
  }
  open(method: string, url: string) {
    this.opened = [method, url]
  }
  setRequestHeader(k: string, v: string) {
    this.headers[k] = v
  }
  send() {
    this.sent = true
  }
  abort() {
    this.aborted = true
    this.dispatchEvent(new Event("abort"))
    this.dispatchEvent(new Event("loadend"))
  }
  /** The storage answers. */
  answer(status: number) {
    this.status = status
    this.dispatchEvent(new Event("load"))
    this.dispatchEvent(new Event("loadend"))
  }
}

const info = (over: Record<string, unknown> = {}) => ({
  code: 200,
  message: "success",
  data: {
    upload_url: "https://storage.example/put",
    method: "PUT",
    chunk_size: 0,
    headers: { "X-A": "1" },
    ...over,
  },
})

const upload = (signal?: AbortSignal) =>
  HttpDirectUpload(
    "/d/a.bin",
    new File([new Uint8Array(10)], "a.bin"),
    vi.fn(),
    false,
    false,
    false,
    undefined,
    { signal },
  )

const realXhr = globalThis.XMLHttpRequest
beforeEach(() => {
  made.length = 0
  post.mockReset()
  globalThis.XMLHttpRequest = FakeXhr as unknown as typeof XMLHttpRequest
})
afterEach(() => {
  globalThis.XMLHttpRequest = realXhr
})

describe("direct upload: a cancel", () => {
  it("passes the signal to the request for the upload address", async () => {
    post.mockResolvedValue(info())
    const ctl = new AbortController()
    const p = upload(ctl.signal)
    await vi.waitFor(() => expect(made).toHaveLength(1))
    expect(post.mock.calls[0][2]).toMatchObject({ signal: ctl.signal })
    made[0].answer(200)
    await expect(p).resolves.toBeUndefined()
    expect(made[0].sent).toBe(true)
  })

  it("while the server is asked: nothing is sent to the storage", async () => {
    const ctl = new AbortController()
    post.mockImplementation(async () => {
      ctl.abort()
      // request.ts answers a stopped request instead of throwing
      return { code: undefined, message: "canceled", transport: "network" }
    })
    await expect(upload(ctl.signal)).rejects.toThrow("canceled")
    expect(made).toHaveLength(0)
  })

  it("after the address came back, the single request is never sent", async () => {
    const ctl = new AbortController()
    post.mockImplementation(async () => {
      ctl.abort()
      return info()
    })
    await expect(upload(ctl.signal)).rejects.toThrow("canceled")
    expect(made.every((x) => !x.sent && !x.opened)).toBe(true)
  })

  it("during a single request stops it, as canceled", async () => {
    post.mockResolvedValue(info())
    const ctl = new AbortController()
    const p = upload(ctl.signal)
    await vi.waitFor(() => expect(made[0]?.sent).toBe(true))
    ctl.abort()
    await expect(p).rejects.toThrow("canceled")
    expect(made[0].aborted).toBe(true)
  })

  it("between chunks sends no further chunk", async () => {
    post.mockResolvedValue(info({ chunk_size: 4 }))
    const ctl = new AbortController()
    const p = upload(ctl.signal)
    await vi.waitFor(() => expect(made[0]?.sent).toBe(true))
    expect(made[0].headers["Content-Range"]).toBe("bytes 0-3/10")
    ctl.abort()
    await expect(p).rejects.toThrow("canceled")
    expect(made).toHaveLength(1)
  })
})

describe("abortWith", () => {
  it("an already canceled signal: rejects and says not to send", () => {
    const ctl = new AbortController()
    ctl.abort()
    const reject = vi.fn()
    const xhr = new FakeXhr() as unknown as XMLHttpRequest
    expect(abortWith(xhr, ctl.signal, reject)).toBe(true)
    expect(reject).toHaveBeenCalledWith(new Error("canceled"))
  })

  it("a live signal or none: go on", () => {
    const reject = vi.fn()
    const xhr = new FakeXhr() as unknown as XMLHttpRequest
    expect(abortWith(xhr, undefined, reject)).toBe(false)
    expect(abortWith(xhr, new AbortController().signal, reject)).toBe(false)
    expect(reject).not.toHaveBeenCalled()
  })
})
