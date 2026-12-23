import { render, screen, waitFor } from "@solidjs/testing-library"
import { createSignal, onCleanup, type JSX } from "solid-js"
import { beforeEach, describe, expect, it, vi } from "vitest"

const [path, setPath] = createSignal("/@dashboard")
vi.mock("~/hooks", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/hooks")>()),
  useT: () => (k: string) => k,
  useRouter: () => ({
    pathname: path,
    isShare: () => path().startsWith("/@s"),
  }),
}))

import { bus } from "~/utils"
import { me, setMe } from "~/store"
import { onSessionEnd } from "~/store/session"
import { changeToken } from "~/utils/request"
import { loadMe, SessionGate, sameUser } from "../MustUser"

const user = (over: Record<string, unknown> = {}) =>
  ({
    id: 7,
    username: "u",
    password: "",
    base_path: "/",
    role: 2,
    disabled: false,
    permission: 1,
    sso_id: "",
    otp: false,
    allow_ldap: false,
    ...over,
  }) as any

const mount = (ui: () => JSX.Element) => render(ui)

const ok = (data: any) => ({ code: 200, message: "ok", data })

let mounts = 0
let unmounts = 0
const Probe = () => {
  mounts++
  onCleanup(() => unmounts++)
  return <div>child</div>
}

beforeEach(() => {
  mounts = 0
  unmounts = 0
  setMe({} as any)
  setPath("/@dashboard")
  vi.restoreAllMocks()
})

describe("SessionGate", () => {
  it("holds the children until the first /me, then asks only on a section change", async () => {
    const fetchMe = vi.fn(async () => ok(user()))
    mount(() => (
      <SessionGate fetchMe={fetchMe}>
        <Probe />
      </SessionGate>
    ))
    expect(screen.queryByText("child")).toBeNull()
    await screen.findByText("child")
    expect(fetchMe).toHaveBeenCalledTimes(1)

    // Same section (a directory change in the file browser): no request.
    setPath("/@dashboard")
    await Promise.resolve()
    expect(fetchMe).toHaveBeenCalledTimes(1)

    // Another section: revalidated in the background, the subtree stays.
    const first = me()
    setPath("/@transfers")
    await waitFor(() => expect(fetchMe).toHaveBeenCalledTimes(2))
    await Promise.resolve()
    expect(mounts).toBe(1)
    expect(unmounts).toBe(0)
    expect(screen.getByText("child")).toBeTruthy()
    // An equal answer must not replace me().
    expect(me()).toBe(first)
  })

  it("replaces me() when the user really changed", async () => {
    const fetchMe = vi
      .fn()
      .mockResolvedValueOnce(ok(user()))
      .mockResolvedValueOnce(ok(user({ permission: 5 })))
    mount(() => (
      <SessionGate fetchMe={fetchMe}>
        <Probe />
      </SessionGate>
    ))
    await screen.findByText("child")
    setPath("/@media")
    await waitFor(() => expect(me().permission).toBe(5))
    expect(unmounts).toBe(0)
  })

  it("sets a guest when the /me of a share page fails", async () => {
    setPath("/@s/abc")
    const fetchMe = vi.fn(async () => ({
      code: 401,
      message: "no",
      data: null,
    }))
    mount(() => (
      <SessionGate fetchMe={fetchMe as any}>
        <Probe />
      </SessionGate>
    ))
    await screen.findByText("child")
    expect(me().username).toBe("guest")
  })

  it("sends a 401 on any other page to the login page and keeps the spinner", async () => {
    const to = vi.fn()
    bus.on("to", to)
    const fetchMe = vi.fn(async () => ({
      code: 401,
      message: "no",
      data: null,
    }))
    mount(() => (
      <SessionGate fetchMe={fetchMe as any}>
        <Probe />
      </SessionGate>
    ))
    await waitFor(() => expect(to).toHaveBeenCalled())
    expect(mounts).toBe(0)
    bus.off("to", to)
  })
})

// P0-2 (AUDIT_2026-12-23): a /me that fails keeps no one signed in. Before,
// the gate let the children in whenever me() still held an id, so the admin
// of before stayed on screen (with their rights) behind any failure.
describe("SessionGate: a failed /me", () => {
  const admin = () => user({ id: 1, username: "admin", role: 2 })

  it("a 500 on revalidation takes the old user off the screen", async () => {
    const fetchMe = vi
      .fn()
      .mockResolvedValueOnce(ok(admin()))
      .mockResolvedValueOnce({ code: 500, message: "boom", data: null })
    mount(() => (
      <SessionGate fetchMe={fetchMe}>
        <Probe />
      </SessionGate>
    ))
    await screen.findByText("child")
    setPath("/@media")
    await waitFor(() => expect(fetchMe).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(screen.queryByText("child")).toBeNull())
    expect(me().id).toBeUndefined()
    expect(unmounts).toBe(1)
  })

  it("a 401 on revalidation ends the session: me() and every per-user cache", async () => {
    const { onSessionEnd } = await import("~/store/session")
    const forgot = vi.fn()
    const off = onSessionEnd(forgot)
    const to = vi.fn()
    bus.on("to", to)
    try {
      localStorage.setItem("token", "old")
      const { r } = await import("~/utils/request")
      r.defaults.headers.common["Authorization"] = "old"
      const fetchMe = vi
        .fn()
        .mockResolvedValueOnce(ok(admin()))
        .mockResolvedValueOnce({ code: 401, message: "expired", data: null })
      mount(() => (
        <SessionGate fetchMe={fetchMe}>
          <Probe />
        </SessionGate>
      ))
      await screen.findByText("child")
      setPath("/@media")
      await waitFor(() => expect(to).toHaveBeenCalled())
      await waitFor(() => expect(screen.queryByText("child")).toBeNull())
      expect(me().id).toBeUndefined()
      expect(forgot).toHaveBeenCalled()
      expect(localStorage.getItem("token")).toBe("")
    } finally {
      off()
      bus.off("to", to)
    }
  })

  it("a first load that fails after an earlier user does not let that user in", async () => {
    // the last user is still in me() (signed out without a reload, before the fix)
    setMe(admin())
    const fetchMe = vi.fn(async () => ({
      code: 500,
      message: "boom",
      data: null,
    }))
    mount(() => (
      <SessionGate fetchMe={fetchMe as any}>
        <Probe />
      </SessionGate>
    ))
    await waitFor(() => expect(fetchMe).toHaveBeenCalled())
    await new Promise((r) => setTimeout(r, 20))
    expect(mounts).toBe(0)
    expect(me().id).toBeUndefined()
  })
})

describe("sameUser", () => {
  it("compares every field of the user", () => {
    expect(sameUser(user(), user())).toBe(true)
    expect(sameUser(user(), user({ role: 1 }))).toBe(false)
    expect(sameUser(user(), user({ base_path: "/x" }))).toBe(false)
  })
})

describe("loadMe: a 401 (P2-10)", () => {
  it("ends the session even when there was no token to drop (a guest from a share page)", async () => {
    // a guest browsing a share: no token, me() is the guest
    changeToken("")
    setMe(user({ id: 2, username: "guest", role: 1 }))
    const ended = vi.fn()
    const off = onSessionEnd(ended)
    try {
      const ok = await loadMe(
        async () => ({ code: 401, message: "unauthorized", data: null }) as any,
        { share: false, quiet: true },
      )
      expect(ok).toBe(false)
      expect(ended).toHaveBeenCalled()
      expect(me().id).toBeUndefined()
    } finally {
      off()
    }
  })
})
