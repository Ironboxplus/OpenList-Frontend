// The upload panel (Phase 3B, Bug 2): the files of one drop or pick are one
// batch sent with the File-Batch-* headers' values; each file can be stopped;
// and the refreshes after an upload reload only the folder the files went to,
// and only while it is still the one shown (the late one refreshed whatever
// folder the user had moved on to).
import { fireEvent, render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  path: "/a",
  refresh: vi.fn(),
  intent: undefined as File[] | undefined,
  upload: vi.fn(),
}))
vi.mock("~/hooks", () => ({
  usePath: () => ({ refresh: h.refresh }),
  useRouter: () => ({ pathname: () => h.path }),
  useT: () => (k: string) => k,
}))
vi.mock("~/store", () => ({
  getMainColor: () => "#000",
  uploadConfig: { asTask: true, overwrite: false, rapid: false },
  setUploadConfig: vi.fn(),
}))
vi.mock("../uploads", () => ({
  getUploads: () => [{ name: "Stream", upload: h.upload }],
}))
vi.mock("../upload-intent", () => ({
  takeUploadIntent: () => h.intent,
  acceptUploads: vi.fn(),
}))
vi.mock("~/components", () => ({ SelectWrapper: () => null }))

import { localUploads } from "~/features/transfers/local-uploads"
import Upload from "../Upload"
import { batchOf } from "../batch"

const f = (name: string) => new File(["x"], name)

beforeEach(() => {
  h.path = "/a"
  h.refresh.mockReset()
  h.upload.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
  localUploads.remove(localUploads.list().map((u) => u.id))
})

describe("the files added together", () => {
  it("a folder is one batch named after it, going into it", () => {
    const b = batchOf([f("pics/1.jpg"), f("pics/sub/2.jpg")], "/115", "id1")
    expect(b).toEqual({ id: "id1", name: "pics", target: "/115/pics" })
  })

  it("loose files are one batch going into the folder shown", () => {
    expect(batchOf([f("a.txt"), f("b.txt"), f("c.txt")], "/115", "i")).toEqual({
      id: "i",
      name: "a.txt +2",
      target: "/115",
    })
    expect(batchOf([f("a.txt")], "/115", "i").name).toBe("a.txt")
  })

  it("every file of one drop is uploaded with the same batch", async () => {
    h.intent = [f("pics/1.jpg"), f("pics/2.jpg")]
    h.upload.mockResolvedValue(undefined)
    render(() => <Upload />)
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(2))
    const batches = h.upload.mock.calls.map((c) => c[7]?.batch)
    expect(batches[0]).toEqual({ id: batches[1].id, name: "pics" })
    expect(batches[0].id).toBeTruthy()
    expect(localUploads.list().map((u) => u.batchTarget)).toEqual([
      "/a/pics",
      "/a/pics",
    ])
  })
})

describe("after the upload", () => {
  it("the late refresh does not reload a folder the user moved on to", async () => {
    vi.useFakeTimers()
    h.intent = [f("x.txt")]
    h.upload.mockResolvedValue(undefined)
    render(() => <Upload />)
    await vi.advanceTimersByTimeAsync(10)
    expect(h.refresh).toHaveBeenCalledTimes(1)
    h.path = "/elsewhere"
    await vi.advanceTimersByTimeAsync(6000)
    expect(h.refresh).toHaveBeenCalledTimes(1)
  })

  it("the late refresh reloads the folder while it is still shown", async () => {
    vi.useFakeTimers()
    h.intent = [f("x.txt")]
    h.upload.mockResolvedValue(undefined)
    render(() => <Upload />)
    await vi.advanceTimersByTimeAsync(6000)
    expect(h.refresh.mock.calls).toEqual([[], [undefined, true]])
  })

  it("an upload that ends after the user left does not refresh the new folder", async () => {
    vi.useFakeTimers()
    h.intent = [f("x.txt")]
    let release!: () => void
    h.upload.mockImplementation(
      () => new Promise<undefined>((r) => (release = () => r(undefined))),
    )
    render(() => <Upload />)
    await vi.advanceTimersByTimeAsync(10)
    h.path = "/elsewhere"
    release()
    await vi.advanceTimersByTimeAsync(6000)
    expect(h.refresh).not.toHaveBeenCalled()
  })
})

describe("stopping a file", () => {
  it("Cancel aborts its request and it ends canceled, not failed", async () => {
    h.intent = [f("big.bin")]
    let seen: AbortSignal | undefined
    h.upload.mockImplementation(
      (...args: any[]) =>
        new Promise((_, reject) => {
          seen = args[7]?.signal
          seen?.addEventListener("abort", () => reject(new Error("canceled")))
        }),
    )
    render(() => <Upload />)
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(1))
    fireEvent.click(await screen.findByTestId("upload-cancel"))
    expect(seen?.aborted).toBe(true)
    await waitFor(() => expect(localUploads.list()[0].status).toBe("canceled"))
    // and it stays so once the aborted request has given up
    await new Promise((r) => setTimeout(r, 0))
    expect(localUploads.list()[0]).toMatchObject({
      status: "canceled",
      msg: "",
    })
  })

  it("a file canceled while it waits its turn is never sent", async () => {
    // three at a time: the fourth waits
    h.intent = [f("1"), f("2"), f("3"), f("4")]
    const releases: (() => void)[] = []
    h.upload.mockImplementation(
      () => new Promise<undefined>((r) => releases.push(() => r(undefined))),
    )
    render(() => <Upload />)
    await waitFor(() => expect(h.upload).toHaveBeenCalledTimes(3))
    const fourth = localUploads.list()[3]
    localUploads.cancel([fourth.id])
    releases.forEach((r) => r())
    await waitFor(() =>
      expect(
        localUploads.list().filter((u) => u.status === "success"),
      ).toHaveLength(3),
    )
    expect(h.upload).toHaveBeenCalledTimes(3)
    expect(localUploads.list()[3].status).toBe("canceled")
  })
})
