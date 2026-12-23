import { Navigate, useParams } from "@solidjs/router"
import { Component, lazy, Show } from "solid-js"
import { Forbidden } from "~/features/shell/states"
import { joinBase } from "~/utils/path"
import {
  availableOn,
  canAccess,
  manageSubPath,
  MOVED,
  routePath,
  SETTINGS,
  settingsForBackend,
  visibleSettings,
  type SettingPermission,
} from "~/features/settings/registry"
import { SettingsHome } from "~/features/settings/SettingsHome"
import { me } from "~/store"
import type { BackendKind } from "~/utils/backend"
import {
  entryComponents,
  PROFILE_PATH,
  routeComponents,
} from "./route-components"

interface Route {
  /** Path below /@manage; "" is the index. */
  to: string
  component: Component
  /** Only mounted on these backends; unset means every backend. */
  backend?: BackendKind[]
}

/**
 * A page reached from another one (an editor from its list) and not listed
 * itself. It is open to whoever may open the page it belongs to, `of`: the
 * registry's permission of that page, so a form is never more open than its
 * list (AUDIT 2026-12-23 P0-4: these were mounted for every signed-in user).
 * `permission` names it where no listed page fits.
 */
interface HiddenRoute extends Route {
  of?: string
  permission?: SettingPermission
}

const hide_routes: HiddenRoute[] = [
  {
    to: "/storages/add",
    of: "/@manage/storages",
    component: lazy(() => import("./storages/AddOrEdit")),
  },
  {
    to: "/storages/edit/:id",
    of: "/@manage/storages",
    component: lazy(() => import("./storages/AddOrEdit")),
  },
  {
    to: "/shares/add",
    of: "/@manage/shares",
    component: lazy(() => import("./shares/AddOrEdit")),
  },
  {
    to: "/shares/edit/:id",
    of: "/@manage/shares",
    component: lazy(() => import("./shares/AddOrEdit")),
  },
  {
    to: "/users/add",
    of: "/@manage/users",
    component: lazy(() => import("./users/AddOrEdit")),
  },
  {
    to: "/users/edit/:id",
    of: "/@manage/users",
    component: lazy(() => import("./users/AddOrEdit")),
  },
  {
    to: "/metas/add",
    of: "/@manage/metas",
    component: lazy(() => import("./metas/AddOrEdit")),
  },
  {
    to: "/metas/edit/:id",
    of: "/@manage/metas",
    component: lazy(() => import("./metas/AddOrEdit")),
  },
  {
    // one's own second factor (Profile's "Enable 2FA"): any signed-in user
    to: "/2fa",
    permission: "general",
    component: lazy(() => import("./users/2fa")),
  },
  {
    to: "/plugins/add",
    of: "/@manage/plugins",
    backend: ["ts-worker"],
    component: lazy(() => import("./plugins/AddPlugin")),
  },
  {
    to: "/plugins/config/:id",
    of: "/@manage/plugins",
    backend: ["ts-worker"],
    component: lazy(() => import("./plugins/ConfigPlugin")),
  },
  {
    // the storage form's helper window
    to: "/messenger",
    of: "/@manage/storages",
    component: lazy(() => import("./messenger/Messenger")),
  },
]

/** Who may open a hidden page: as its page, else as named, else admins. */
export const hiddenPermission = (
  r: Pick<HiddenRoute, "of" | "permission">,
): SettingPermission => {
  if (r.permission) return r.permission
  const page = r.of
    ? SETTINGS.find((e) => routePath(e.route) === r.of)
    : undefined
  return page?.permission ?? "admin"
}

/** An old address of a page that moved: it leads to the new one, in place. */
const movedTo = (target: string) => () => <Navigate href={joinBase(target)} />

/** Settings landing page: the registry, filtered to what this user may open. */
const SettingsIndex = () => <SettingsHome items={visibleSettings(me())} />

/** A page the user lacks permission for shows Forbidden instead of the page. */
const guarded =
  (permission: SettingPermission | undefined, Page: Component) => () => (
    <Show when={canAccess(permission, me())} fallback={<Forbidden />}>
      <Page />
    </Show>
  )

/**
 * A page made for one `:id`, made anew when the address names another.
 *
 * P1-20: the editors (storages, shares, users, metas, the plugin config) read
 * their `:id` once, when made. From one item's editor to another's the router
 * keeps the page, which went on showing, and saving, the first item.
 */
export const perId = (Page: Component) => () => {
  const params = useParams()
  // keyed, with a child that takes the value: only such a child is made
  // anew (untracked) for each new value; a child without the argument is
  // not, and the page stayed on the first item (P0-2).
  return (
    <Show when={{ id: params.id }} keyed>
      {(_k) => <Page />}
    </Show>
  )
}

/** Built when the settings area mounts: the backend is known only after boot. */
export const getRoutes = (): Route[] => {
  const acc = new Map<string, Route>()
  acc.set("", { to: "", component: SettingsIndex })
  // Profile left the settings list for the account menu but keeps its page.
  acc.set(PROFILE_PATH, {
    to: PROFILE_PATH,
    component: routeComponents[PROFILE_PATH],
  })
  for (const entry of settingsForBackend()) {
    const sub = manageSubPath(entry.route)
    // Entries that share a page (plugins / cluster) register it once.
    if (!sub || acc.has(sub)) continue
    acc.set(sub, {
      to: sub,
      component: guarded(
        entry.permission,
        entryComponents[entry.id] ?? routeComponents[sub],
      ),
    })
  }
  for (const [from, target] of Object.entries(MOVED)) {
    const sub = manageSubPath(from)
    if (sub && !acc.has(sub))
      acc.set(sub, { to: sub, component: movedTo(target) })
  }
  const hidden = hide_routes
    .filter((r) => availableOn(r.backend))
    .map((r): Route => ({
      to: r.to,
      backend: r.backend,
      component: guarded(
        hiddenPermission(r),
        r.to.includes("/:id") ? perId(r.component) : r.component,
      ),
    }))
  return [...acc.values(), ...hidden]
}
