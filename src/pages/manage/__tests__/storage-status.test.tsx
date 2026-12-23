// A storage being loaded again reports status "reloading": a state on its way
// back, not the failure text every unknown status was taken for.
import { cleanup, render } from "@solidjs/testing-library"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { Storage } from "~/types"

vi.mock("~/hooks", () => ({
  useT: () => (k: string, _p?: unknown, fallback?: string) =>
    k.startsWith("storages.table_fields.status.") ? `[${k}]` : (fallback ?? k),
}))

import { StorageStatus } from "../storages/Storage"

const storage = (status: string) => ({ id: 1, status }) as unknown as Storage

afterEach(cleanup)

describe("StorageStatus", () => {
  it("shows a reloading storage as work in progress, not as an error", () => {
    const { container } = render(() => (
      <StorageStatus storage={storage("reloading")} />
    ))
    const badge = container.querySelector("[data-status]")!
    expect(badge.getAttribute("data-status")).toBe("info")
    expect(container.textContent).toContain(
      "[storages.table_fields.status.reloading]",
    )
    expect(container.textContent).not.toContain("common.error")
  })

  it("keeps working, disabled and failures as they were", () => {
    const status = (s: string) => {
      const { container, unmount } = render(() => (
        <StorageStatus storage={storage(s)} />
      ))
      const tone = container
        .querySelector("[data-status]")!
        .getAttribute("data-status")
      unmount()
      return tone
    }
    expect(status("work")).toBe("success")
    expect(status("disabled")).toBe("neutral")
    expect(status("failed init storage: token expired")).toBe("error")
    // a status that only looks like a known one is still a failure
    expect(status("toString")).toBe("error")
  })
})
