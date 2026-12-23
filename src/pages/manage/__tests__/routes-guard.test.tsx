// P0-4 (AUDIT_2026-12-23): the editors behind the settings lists (add / edit
// a storage, a user, a share, a meta) and the storage form's messenger were
// mounted for every signed-in user, so typing their address opened them past
// the guard of their list. Each now opens for whoever may open its list.
import { memoryIntegration, Router } from "@solidjs/router"
import { render, screen, waitFor } from "@solidjs/testing-library"
import { afterEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({ me: {} as Record<string, unknown> }))
vi.mock("~/store", () => ({ me: () => state.me }))
vi.mock("~/features/settings/SettingsHome", () => ({
  SettingsHome: () => null,
}))
vi.mock("~/features/shell/states", () => ({
  Forbidden: () => <p>forbidden</p>,
}))
vi.mock("../storages/AddOrEdit", () => ({ default: () => <p>page</p> }))
vi.mock("../shares/AddOrEdit", () => ({ default: () => <p>page</p> }))
vi.mock("../users/AddOrEdit", () => ({ default: () => <p>page</p> }))
vi.mock("../metas/AddOrEdit", () => ({ default: () => <p>page</p> }))
vi.mock("../users/2fa", () => ({ default: () => <p>page</p> }))
vi.mock("../messenger/Messenger", () => ({ default: () => <p>page</p> }))

import { getRoutes } from "../routes"

const ADMIN = { id: 1, role: 2, permission: 0 }
const USER = { id: 3, role: 0, permission: 0 }
// a user an admin let manage user info (permission bit 16)
const USER_ADMIN = { id: 4, role: 0, permission: 1 << 16 }
const GUEST = { id: 2, role: 1, permission: 0 }

const open = async (to: string, who: Record<string, unknown>) => {
  state.me = who
  const route = getRoutes().find((r) => r.to === to)
  if (!route) throw new Error(`no route ${to}`)
  const Page = route.component
  // the editors are made per `:id` (perId), which reads the router's params
  const view = render(() => (
    <Router source={memoryIntegration()}>
      <Page />
    </Router>
  ))
  await waitFor(() => {
    if (!screen.queryByText("page") && !screen.queryByText("forbidden"))
      throw new Error("nothing shown yet")
  })
  const shown = screen.queryByText("page") ? "page" : "forbidden"
  view.unmount()
  return shown
}

afterEach(() => {
  state.me = {}
})

describe("a hidden settings page opens for whoever may open its list", () => {
  const adminOnly = [
    "/storages/add",
    "/storages/edit/:id",
    "/metas/add",
    "/metas/edit/:id",
    "/messenger",
  ]
  for (const to of adminOnly) {
    it(`${to}: an admin's, not a user's or a guest's`, async () => {
      expect(await open(to, ADMIN)).toBe("page")
      expect(await open(to, USER)).toBe("forbidden")
      expect(await open(to, GUEST)).toBe("forbidden")
    })
  }

  for (const to of ["/users/add", "/users/edit/:id"]) {
    it(`${to}: who may manage user info, as the user list`, async () => {
      expect(await open(to, ADMIN)).toBe("page")
      expect(await open(to, USER_ADMIN)).toBe("page")
      expect(await open(to, USER)).toBe("forbidden")
    })
  }

  for (const to of ["/shares/add", "/shares/edit/:id"]) {
    it(`${to}: any signed-in user, as the share list, never a guest`, async () => {
      expect(await open(to, USER)).toBe("page")
      expect(await open(to, GUEST)).toBe("forbidden")
    })
  }

  it("/2fa: one's own second factor, never a guest's", async () => {
    expect(await open("/2fa", USER)).toBe("page")
    expect(await open("/2fa", GUEST)).toBe("forbidden")
  })
})
