import { useRouter, useT } from "~/hooks"
import { revealFrom } from "~/platform/motion"
import { toggleColorMode } from "~/store/color-mode"
import type { Resp } from "~/types"
import { changeToken, loginUrlFor, notify, r } from "~/utils"

/**
 * Sign out: the server forgets the session, and this page forgets the user
 * whatever the server answers (an expired token cannot be signed out of, but
 * must not stay signed in here either). changeToken ends the session: me()
 * and every cache kept as this user are cleared (store/session.ts).
 */
export const signOut = async (): Promise<boolean> => {
  const resp = (await r.get("/auth/logout")) as Resp<unknown>
  changeToken()
  return resp.code === 200
}

/** Profile / logout / theme actions shared by the side nav and the tab bar. */
export const useAccountActions = () => {
  const t = useT()
  const { to } = useRouter()
  const logout = async () => {
    if (await signOut()) notify.success(t("manage.logout_success"))
    to(loginUrlFor(location))
  }
  return {
    profile: () => to("/@manage/profile"),
    logout,
    // the new colors spread from the button pressed (P4)
    toggleTheme: (e?: Event) =>
      revealFrom(toggleColorMode, e?.currentTarget as Element | undefined),
  }
}
