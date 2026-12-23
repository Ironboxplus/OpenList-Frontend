import axios, { Canceler } from "axios"
import {
  appendObjs,
  password,
  ObjStore,
  State,
  getPagination,
  objStore,
  getHistoryKey,
  hasHistory,
  recoverHistory,
  clearHistory,
  me,
  shouldKeepState,
  fileShown,
  parentOf,
  setAddressFile,
  setSingleFileShare,
  setViewerPath,
} from "~/store"
import {
  clearShareToken,
  fsGet,
  fsList,
  handleRespWithoutNotify,
  log,
  notify,
  pathJoin,
  shareIdOf,
} from "~/utils"
import { onSessionEnd } from "~/store/session"
import { useFetch } from "./useFetch"
import { useT } from "./useT"
import { useRouter } from "./useRouter"

let first_fetch = true

let cancelObj: Canceler
let cancelList: Canceler

const IsDirRecord: Record<string, boolean> = {}
let globalPage = 1
export const getGlobalPage = () => {
  return globalPage
}
export const setGlobalPage = (page: number) => {
  globalPage = page
  // console.log("setGlobalPage", globalPage)
}
export const resetGlobalPage = () => {
  setGlobalPage(1)
}
// what was learned as one user (which paths are folders, the page, the base
// path redirect) is not the next user's (P0-2)
onSessionEnd(() => {
  for (const k of Object.keys(IsDirRecord)) delete IsDirRecord[k]
  resetGlobalPage()
  first_fetch = true
})
export const usePath = () => {
  const t = useT()
  const { pathname, to, searchParams, isShare } = useRouter()
  // A share is entered with its token (see utils/share-auth.ts), never with
  // the password cookie of the folder prompt.
  const pwd = () => (isShare() ? "" : password())
  const [, getObj] = useFetch((path: string) =>
    fsGet(
      path,
      pwd(),
      new axios.CancelToken((c) => {
        cancelObj = c
      }),
    ),
  )
  const pagination = getPagination()
  if (pagination.type === "pagination") {
    setGlobalPage(parseInt(searchParams["page"]) || 1)
  }
  const [, getObjs] = useFetch(
    (arg?: {
      path: string
      index?: number
      size?: number
      force?: boolean
    }) => {
      const page = {
        index: arg?.index,
        size: arg?.size,
      }
      // setSearchParams(page);
      return fsList(
        arg?.path,
        pwd(),
        page.index,
        page.size,
        arg?.force,
        new axios.CancelToken((c) => {
          cancelList = c
        }),
      )
    },
  )
  // set a path must be a dir
  const setPathAs = (path: string, dir = true, push = false) => {
    if (push) {
      path = pathJoin(pathname(), path)
    }
    if (dir) {
      IsDirRecord[path] = true
    } else {
      delete IsDirRecord[path]
    }
  }

  // record is second time password is wrong
  let retry_pass = false
  // handle pathname change
  // if confirm current path is dir, fetch List directly
  // if not, fetch get then determine if it is dir or file
  /** True when what the path shows (from history, or listed) arrived. */
  const handlePathChange = (
    path: string,
    index?: number,
    rp?: boolean,
    force?: boolean,
    quiet = false,
  ): Promise<boolean> => {
    cancelObj?.()
    cancelList?.()
    retry_pass = rp ?? false
    ObjStore.setErr("")
    if (hasHistory(path, index)) {
      log(`handle [${getHistoryKey(path, index)}] from history`)
      return recoverHistory(path, index).then(() => true)
    } else if (IsDirRecord[path]) {
      log(`handle [${getHistoryKey(path, index)}] as folder`)
      return handleFolder(
        path,
        index,
        undefined,
        undefined,
        force,
        false,
        quiet,
      )
    } else {
      log(`handle [${getHistoryKey(path, index)}] as obj`)
      return handleObj(path, index, quiet)
    }
  }

  // handle enter obj that don't know if it is dir or file
  /** True when the object came (and, for a folder, its listing). */
  const handleObj = async (
    path: string,
    index?: number,
    quiet = false,
  ): Promise<boolean> => {
    shouldKeepState() || quiet || ObjStore.setState(State.FetchingObj)
    const resp = await getObj(path)
    let arrived = false
    let listing: Promise<boolean> | undefined
    handleRespWithoutNotify(
      resp,
      (data) => {
        arrived = true
        ObjStore.setProvider(data.provider)
        ObjStore.setMountDetails(data.mount_details)
        ObjStore.setShareLimits(data.allow_preview, data.allow_download)
        if (data.is_dir) {
          ObjStore.setObj(data)
          setPathAs(path)
          listing = handleFolder(
            path,
            index,
            undefined,
            false,
            false,
            false,
            quiet,
          )
          return
        }
        // A file opens over its folder (store/viewer.ts): the folder is
        // listed first, then the viewer opens the file.
        setAddressFile({ path, obj: data })
        if (isShare() && parentOf(path) === "/@s") {
          // a share of one file: its root is the file, a folder of one
          setSingleFileShare(true)
          ObjStore.setListing(path, [data], 1)
          ObjStore.setWrite(false)
          ObjStore.setReadme(data.readme)
          ObjStore.setHeader(data.header)
          setViewerPath(path)
          shouldKeepState() || ObjStore.setState(State.Folder)
          return
        }
        // the address now gives the folder as the page: Obj lists it
        setViewerPath(path)
      },
      handleErr,
    )
    return listing ?? arrived
  }

  // change enter a folder or turn page or load more
  // quiet: the folder stays in sight while it is listed again (a refresh), so
  // its rows change in place (features/files/files-motion.ts)
  /** Lists a folder (a page of it); true when the listing arrived. */
  const handleFolder = async (
    path: string,
    index?: number,
    size?: number,
    append = false,
    force?: boolean,
    onlyList = false,
    quiet = false,
  ): Promise<boolean> => {
    if (!size) {
      size = pagination.size
    }
    if (size !== undefined && pagination.type === "all") {
      size = undefined
    }
    if (!onlyList && !quiet && !shouldKeepState())
      ObjStore.setState(append ? State.FetchingMore : State.FetchingObjs)
    const resp = await getObjs({ path, index, size, force })
    let arrived = false
    handleRespWithoutNotify(
      resp,
      (data) => {
        arrived = true
        setGlobalPage(index ?? 1)
        if (append) {
          // an empty page comes as `content: null` (AUDIT 2026-12-23 P0-7)
          appendObjs(data.content ?? [])
        } else {
          ObjStore.setListing(path, data.content ?? [], data.total)
          setSingleFileShare(false)
        }
        if (onlyList) {
          return
        }
        // the file of an open viewer stays the current object
        if (!fileShown()) ObjStore.markFolder()
        ObjStore.setReadme(data.readme)
        ObjStore.setHeader(data.header)
        ObjStore.setWrite(data.write)
        ObjStore.setWriteContentBypass(data.write_content_bypass)
        ObjStore.setProvider(data.provider)
        ObjStore.setDirectUploadTools(data.direct_upload_tools)
        // Keep the header disk-usage widget in sync on folder navigation. The
        // backend piggybacks the current dir's mount usage on this list response
        // (cache-backed), so no extra request is made per click. undefined at the
        // storages-root clears the previous folder's storage so it isn't stale.
        ObjStore.setMountDetails(data.mount_details)
        ObjStore.setShareLimits(data.allow_preview, data.allow_download)
        shouldKeepState() || ObjStore.setState(State.Folder)
      },
      onlyList
        ? (msg: string, code?: number) => {
            if (code !== 403) {
              handleErr(msg, code)
            }
          }
        : (msg: string, code?: number) => {
            // a page that did not come leaves what is listed in sight
            if (append && objStore.state === State.FetchingMore)
              ObjStore.setState(State.Folder)
            handleErr(msg, code)
          },
    )
    return arrived
  }

  const handleErr = (msg: string, code?: number) => {
    if (isShare() && (code === 401 || code === 403)) {
      // The token is gone, expired or no longer fits the share's password.
      clearShareToken(shareIdOf(pathname()))
    }
    if (code === 403) {
      // On a share this is only ever "password required or wrong".
      ObjStore.setState(State.NeedPassword)
      if (retry_pass) {
        notify.error(msg)
      }
    } else if (isShare() && code === 429) {
      // Too many wrong passwords: stay on the prompt and say wait.
      ObjStore.setState(State.NeedPassword)
      notify.error(msg)
    } else if (isShare() && code === 404) {
      ObjStore.setErr(t("shares.not_found"))
    } else if (isShare() && code === 410) {
      ObjStore.setErr(t("shares.expired_or_used_up"))
    } else {
      const basePath = me().base_path
      if (
        first_fetch &&
        basePath != "/" &&
        pathname().includes(basePath) &&
        msg.endsWith("object not found")
      ) {
        first_fetch = false
        to(pathname().replace(basePath, ""))
        return
      }
      if (code === undefined || code >= 0) {
        ObjStore.setErr(msg)
      }
    }
  }
  const loadMore = () => {
    return handleFolder(pathname(), globalPage + 1, undefined, true)
  }
  return {
    handlePathChange,
    handleFolder,
    setPathAs,
    refresh: async (retry_pass?: boolean, force?: boolean) => {
      const path = pathname()
      const scroll = window.scrollY
      clearHistory(path, globalPage)
      // the same listing in sight: list it again without the skeleton
      const quiet = objStore.state === State.Folder && objStore.listed === path
      if (
        pagination.type === "load_more" ||
        pagination.type === "auto_load_more"
      ) {
        const page = globalPage
        resetGlobalPage()
        // more than one page shown: the first one alone would drop the rest
        // for a moment, so this one is not quiet
        const first = await handlePathChange(
          path,
          globalPage,
          retry_pass,
          force,
          quiet && page <= 1,
        )
        // Back to as many pages as were shown. A page that does not come
        // ends it: asking again at once would only fail again, for ever
        // (AUDIT 2026-12-23 P0-3); its error is what handleErr recorded.
        // So does leaving the folder, or reaching its end. A first page
        // that did not come asks for no second (P2-10).
        while (first && globalPage < page) {
          if (!(await loadMore())) break
          if (pathname() !== path) break
          if (objStore.objs.length >= objStore.total) break
        }
      } else {
        await handlePathChange(path, globalPage, retry_pass, force, quiet)
      }
      window.scroll({ top: scroll, behavior: "smooth" })
    },
    loadMore,
    allLoaded: () => globalPage >= Math.ceil(objStore.total / pagination.size),
  }
}
