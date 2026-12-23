// P1-20: while the cluster status could not be read, the page toasted the
// failure every 5s for as long as it was open, and a poll slower than 5s
// piled up on the next.
import { cleanup, render } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Answer = { code: number; message: string; data?: unknown }

const h = vi.hoisted(() => ({
  answers: [] as (() => Promise<Answer>)[],
  asked: 0,
}))

vi.mock("~/utils/notify", async () => (await import("./mocks")).notifyMock())
vi.mock("~/hooks", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useT: () => (k: string) => k,
}))
vi.mock("~/features/settings/form", () => ({
  FieldRenderer: () => null,
  SettingsSection: (p: { children?: unknown }) => (
    <section>{p.children as never}</section>
  ),
}))
vi.mock("../plugins/ClusterGroups", () => ({ ClusterGroups: () => null }))
vi.mock("../plugins/ClusterOverview", () => ({
  ClusterStats: () => <div data-testid="stats" />,
  ClusterOverview: () => null,
}))
vi.mock("../plugins/api", () => ({
  getClusterConfig: () => {
    h.asked++
    const next = h.answers.length > 1 ? h.answers.shift()! : h.answers[0]
    return next()
  },
  getClusterKey: vi.fn(),
  setClusterConfig: vi.fn(),
  setClusterGroups: vi.fn(),
  setClusterRefresher: vi.fn(),
}))

import { notify } from "~/utils/notify"
import ClusterConfig, { POLL_MS } from "../plugins/ClusterConfig"
import { STALE_AFTER } from "../poll-health"

const ok = (): Promise<Answer> =>
  Promise.resolve({
    code: 200,
    message: "",
    data: {
      config: { enabled: true, key: "", label: "", addr: "", seeds: [] },
      status: { groups: [], nodes: [] },
    },
  })
const down = (): Promise<Answer> =>
  Promise.resolve({ code: 500, message: "cluster unreachable" })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval"] })
  h.answers = []
  h.asked = 0
  vi.mocked(notify.error).mockClear()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe("cluster status polling", () => {
  it("says nothing in toasts while it fails, and marks the panels stale", async () => {
    h.answers = [ok, down]
    const { queryByTestId } = render(() => <ClusterConfig />)
    await vi.advanceTimersByTimeAsync(0)
    expect(h.asked).toBe(1)
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(h.asked).toBeGreaterThan(STALE_AFTER)
    expect(notify.error).not.toHaveBeenCalled()
    expect(queryByTestId("cluster-stale")).not.toBeNull()
  })

  it("waits longer after each failure in a row", async () => {
    h.answers = [ok, down]
    render(() => <ClusterConfig />)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(h.asked).toBe(2)
    // one failure: twice the wait
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(h.asked).toBe(2)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(h.asked).toBe(3)
  })

  it("asks once at a time, however slow the answer", async () => {
    let answer!: (a: Answer) => void
    h.answers = [ok, () => new Promise<Answer>((r) => (answer = r)), ok]
    render(() => <ClusterConfig />)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(h.asked).toBe(2)
    await vi.advanceTimersByTimeAsync(POLL_MS * 6)
    expect(h.asked).toBe(2)
    answer({ code: 200, message: "", data: (await ok()).data })
    await vi.advanceTimersByTimeAsync(POLL_MS)
    expect(h.asked).toBe(3)
  })

  it("is fresh again once it answers", async () => {
    h.answers = [ok, down, down, down, ok]
    const { queryByTestId } = render(() => <ClusterConfig />)
    await vi.advanceTimersByTimeAsync(0)
    for (let i = 0; i < 3; i++) await vi.advanceTimersByTimeAsync(60_000)
    expect(h.asked).toBeGreaterThanOrEqual(5)
    expect(queryByTestId("cluster-stale")).toBeNull()
  })
})
