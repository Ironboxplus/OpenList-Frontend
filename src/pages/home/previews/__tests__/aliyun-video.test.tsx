// P1-10: the Aliyun transcoded-video preview made its player and its
// 14-minute address refresh after it was closed (the answer came late), and
// a failed answer crashed on the player that was never made.
import { cleanup, render } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Resp = { code: number; message: string; data?: unknown }

const h = vi.hoisted(() => ({
  answer: undefined as unknown as Promise<Resp>,
  made: 0,
  destroyed: 0,
}))

vi.mock("~/hooks", () => ({
  useRouter: () => ({
    pathname: () => "/v/a.mp4",
    searchParams: {},
    replace: () => {},
  }),
  useLink: () => ({ previewLink: () => "https://x/a" }),
  useFetch: () => [() => false, () => h.answer],
}))
vi.mock("~/store", () => ({
  getMainColor: () => "#1890ff",
  getSettingBool: () => false,
  objStore: { objs: [], related: [], obj: { name: "a.mp4" } },
  password: () => "",
  setShouldKeepState: () => {},
  viewerPath: () => "/v/a.mp4",
}))
vi.mock("~/utils", () => ({
  ext: (n: string) => n.split(".").pop() ?? "",
  handleResp: (resp: Resp, ok: (d: unknown) => void) => {
    if (resp.code === 200) ok(resp.data)
  },
  notify: { error: () => {} },
  r: { post: () => undefined },
  safeJsonParse: () => ({}),
}))
vi.mock("artplayer", () => ({
  default: class {
    video = { crossOrigin: "anonymous", src: "" }
    constructor() {
      h.made++
    }
    on() {}
    destroy() {
      h.destroyed++
    }
  },
}))
vi.mock("artplayer-plugin-danmuku", () => ({ default: () => ({}) }))
vi.mock("~/components/artplayer-plugin-ass", () => ({ default: () => ({}) }))
vi.mock("hls.js", () => ({ default: class {} }))
vi.mock("~/app/i18n", () => ({ currentLang: () => "en" }))
vi.mock("../players", () => ({ AutoHeightPlugin: () => ({}) }))
vi.mock("~/features/viewer/auto-next", () => ({ autoNext: () => false }))
vi.mock("~/components/icons", () => ({ ArtPlayerIconsSubtitle: () => null }))

import Preview from "../aliyun_video"

const played = {
  code: 200,
  message: "",
  data: {
    video_preview_play_info: {
      live_transcoding_task_list: [
        { template_id: "FHD", url: "https://x/fhd" },
      ],
    },
  },
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout"] })
  h.made = 0
  h.destroyed = 0
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("aliyun video preview", () => {
  it("makes no player and no timer when closed before the answer", async () => {
    let answer!: (r: Resp) => void
    h.answer = new Promise((r) => (answer = r))
    const { unmount } = render(() => <Preview />)
    unmount()
    answer(played)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.made).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })

  it("does not crash when the answer is an error", async () => {
    h.answer = Promise.resolve({ code: 500, message: "no transcoding" })
    const errors: unknown[] = []
    const onError = (e: PromiseRejectionEvent) => errors.push(e.reason)
    window.addEventListener("unhandledrejection", onError)
    render(() => <Preview />)
    await vi.advanceTimersByTimeAsync(0)
    window.removeEventListener("unhandledrejection", onError)
    expect(h.made).toBe(0)
    expect(errors).toEqual([])
  })

  it("plays, and stops its refresh when closed", async () => {
    h.answer = Promise.resolve(played)
    const { unmount } = render(() => <Preview />)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.made).toBe(1)
    expect(vi.getTimerCount()).toBe(1)
    unmount()
    expect(h.destroyed).toBe(1)
    expect(vi.getTimerCount()).toBe(0)
  })
})
