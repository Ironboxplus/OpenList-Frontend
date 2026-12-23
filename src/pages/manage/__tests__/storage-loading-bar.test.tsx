// P1-18: the storage loading bar polled every 1.5s for good where the answer
// could never change: as a user who is not an admin, and on an older backend
// that answers the endpoint it lacks with its HTML page.
import { cleanup, render } from "@solidjs/testing-library"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const h = vi.hoisted(() => ({
  answers: [] as unknown[],
  asked: 0,
  role: 2,
}))

vi.mock("~/utils", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  r: {
    get: () => {
      h.asked++
      const next = h.answers.length > 1 ? h.answers.shift() : h.answers[0]
      return next instanceof Error
        ? Promise.reject(next)
        : Promise.resolve(next)
    },
  },
}))
vi.mock("~/hooks", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  useT: () => (k: string) => k,
}))
vi.mock("~/store", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  me: () => ({ role: h.role }),
}))
vi.mock("~/features/notifications/service", () => ({ recordError: () => {} }))

import { UserRole } from "~/types"
import {
  MAX_POLL_INTERVAL,
  POLL_INTERVAL,
  StorageLoadingBar,
  nextPollDelay,
} from "../StorageLoadingBar"

const loading = {
  code: 200,
  message: "",
  data: {
    total: 2,
    pending: 0,
    loading: 1,
    loaded: 1,
    failed: 0,
    finished: false,
    items: [],
  },
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
  h.answers = []
  h.asked = 0
  h.role = UserRole.ADMIN
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const settle = () => vi.advanceTimersByTimeAsync(0)

describe("storage loading bar polling", () => {
  it("keeps asking an admin's backend while storages load", async () => {
    h.answers = [loading]
    render(() => <StorageLoadingBar />)
    await settle()
    expect(h.asked).toBe(1)
    await vi.advanceTimersByTimeAsync(POLL_INTERVAL)
    expect(h.asked).toBe(2)
  })

  it("does not ask for a user who is not an admin", async () => {
    h.role = UserRole.GENERAL
    h.answers = [loading]
    render(() => <StorageLoadingBar />)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.asked).toBe(0)
  })

  it("stops on an older backend that answers with its HTML page", async () => {
    h.answers = ["<!doctype html><html><body></body></html>"]
    const { container } = render(() => <StorageLoadingBar />)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.asked).toBe(1)
    expect(container.textContent).toBe("")
  })

  it("stops on a 404 and on a 403", async () => {
    h.answers = [{ code: 404, message: "", transport: "validation" }]
    render(() => <StorageLoadingBar />)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.asked).toBe(1)
    cleanup()
    h.asked = 0
    h.answers = [{ code: 403, message: "You are not an admin" }]
    render(() => <StorageLoadingBar />)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(h.asked).toBe(1)
  })

  it("waits longer after each failure in a row, and asks again", async () => {
    h.answers = [
      { code: undefined, message: "Network Error", transport: "network" },
    ]
    render(() => <StorageLoadingBar />)
    await settle()
    expect(h.asked).toBe(1)
    await vi.advanceTimersByTimeAsync(nextPollDelay(1) - 1)
    expect(h.asked).toBe(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(h.asked).toBe(2)
    await vi.advanceTimersByTimeAsync(nextPollDelay(2))
    expect(h.asked).toBe(3)
  })
})

describe("nextPollDelay", () => {
  it("is the interval while it answers, doubling per failure up to the cap", () => {
    expect(nextPollDelay(0)).toBe(POLL_INTERVAL)
    expect(nextPollDelay(1)).toBe(POLL_INTERVAL * 2)
    expect(nextPollDelay(2)).toBe(POLL_INTERVAL * 4)
    expect(nextPollDelay(20)).toBe(MAX_POLL_INTERVAL)
  })
})
