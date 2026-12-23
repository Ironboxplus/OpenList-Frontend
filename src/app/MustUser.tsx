import {
  createEffect,
  createMemo,
  createSignal,
  JSXElement,
  on,
  Show,
  untrack,
} from "solid-js"
import { Error, FullScreenLoading } from "~/components"
import { useRouter, useT } from "~/hooks"
import { activeNavId } from "~/features/shell/nav-items"
import { Me, me, setMe } from "~/store"
import { PResp } from "~/types"
import { r, handleResp, handleRespWithoutAuthAndNotify } from "~/utils"
import { changeToken } from "~/utils/request"
import { endSession } from "~/store/session"

const GUEST: Me = {
  id: 2,
  username: "guest",
  password: "",
  base_path: "/",
  role: 1,
  disabled: false,
  permission: 0,
  sso_id: "",
  otp: false,
  allow_ldap: false,
}

const FIELDS = Object.keys(GUEST) as (keyof Me)[]

/** Same user, same rights: replacing me() with an equal object only wakes everything up for nothing. */
export const sameUser = (a: Me, b: Me): boolean =>
  FIELDS.every((k) => a[k] === b[k])

const adopt = (next: Me) => {
  if (!sameUser(untrack(me), next)) setMe(next)
}

export interface LoadMeOptions {
  /** A share page: a user who is not signed in browses it as a guest. */
  share: boolean
  /** Background revalidation: failures stay quiet (a 401 still goes to login). */
  quiet?: boolean
  onFail?: (message: string) => void
}

/**
 * The one /me request of the app and what to do with its answer. Pages that
 * need a signed-in user send a 401 to the login page; share pages fall back to
 * a guest on any failure.
 */
export const loadMe = async (
  fetchMe: () => PResp<Me>,
  { share, quiet, onFail }: LoadMeOptions,
): Promise<boolean> => {
  const resp = await fetchMe()
  if (share) {
    handleRespWithoutAuthAndNotify(resp, adopt, () => adopt(GUEST))
    return true
  }
  if (resp.code !== 200) {
    // Who was signed in is no longer known: their rights do not outlive a
    // failed /me (AUDIT 2026-12-23 P0-2). A 401 ends the session (the token
    // and every cache kept as the user, store/session.ts) on the way to the
    // login page; any other failure leaves no one signed in behind the
    // error it shows. The session ends whatever the token was: a guest from a
    // share page has none, so dropping it changed nothing and ended nothing,
    // and the guest went on as me() (P2-10). Ending twice is harmless.
    if (resp.code === 401) changeToken()
    endSession()
  }
  let ok = false
  handleResp(
    resp,
    (data) => {
      ok = true
      adopt(data)
    },
    (msg) => onFail?.(msg),
    true,
    !quiet,
  )
  return ok
}

const fetchMe = (): PResp<Me> => r.get("/me")

/**
 * Asks for the signed-in user once, around the whole shell. Children wait for
 * the first answer; after that moving between sections revalidates /me in the
 * background without unmounting anything, so no page change blanks the shell.
 */
export const SessionGate = (props: {
  children: JSXElement
  /** Test seam. */
  fetchMe?: () => PResp<Me>
}) => {
  const t = useT()
  const { pathname, isShare } = useRouter()
  const [ready, setReady] = createSignal(false)
  const [err, setErr] = createSignal<string>()
  const section = createMemo(
    () => `${isShare() ? "share" : "user"}:${activeNavId(pathname())}`,
  )
  let seq = 0
  createEffect(
    on(section, async () => {
      const mine = ++seq
      const first = !ready()
      const ok = await loadMe(props.fetchMe ?? fetchMe, {
        share: isShare(),
        quiet: !first,
        onFail: (msg) => mine === seq && setErr(msg),
      })
      if (mine !== seq) return
      // Only an answer lets the children in. A 401 is on its way to the
      // login page (the spinner stays); another failure shows its error. The
      // user of before is never shown again on a failed /me, background
      // revalidation included.
      if (ok && me().id !== undefined) {
        setErr(undefined)
        setReady(true)
      } else {
        setReady(false)
      }
    }),
  )
  return (
    <Show
      when={ready() || err() !== undefined}
      fallback={<FullScreenLoading />}
    >
      <Show
        when={err() === undefined}
        fallback={
          <Error msg={t("home.get_current_user_failed") + err()} h="100vh" />
        }
      >
        {props.children}
      </Show>
    </Show>
  )
}
