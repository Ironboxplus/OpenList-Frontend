import { shouldKeepState, ObjStore, objStore, State } from "~/store/obj"
import { getGlobalPage, setGlobalPage } from "~/hooks"
import { encodePath } from "~/utils"
import { onSessionEnd } from "./session"

interface History {
  obj: object
  page: number
  scroll: number
}

export const HistoryMap = new Map<string, History>()
// listings seen as one user are not shown to the next (P0-2)
onSessionEnd(() => HistoryMap.clear())

const waitForNextFrame = () => {
  return new Promise((resolve) => setTimeout(resolve))
}

export const getHistoryKey = (path: string, page?: number) => {
  const pathname = encodePath(path)
  return page && page > 1 ? `${pathname}?page=${page}` : pathname
}

export const recordHistory = (path: string, page?: number) => {
  const obj = JSON.parse(JSON.stringify(objStore))
  // JSON.stringify drops undefined keys, so an absent mountDetails would NOT
  // overwrite a stale value when this snapshot is recovered. Pin it explicitly
  // (null when absent) so back/forward into a no-storage path — e.g. the
  // storages-root — clears the header instead of showing the previous folder's
  // storage usage.
  obj.mountDetails = objStore.mountDetails ?? null
  if (
    ![State.FetchingMore, State.Folder, State.File].includes(objStore.state)
  ) {
    return
  }
  if (objStore.state === State.FetchingMore) {
    obj.state = State.Folder
  }
  const key = getHistoryKey(path, page)
  const history = {
    obj,
    page: page ?? getGlobalPage(),
    scroll: window.scrollY,
  }
  HistoryMap.set(key, history)
  console.log(`record history: [${key}]`)
}

export const recoverHistory = async (path: string, page?: number) => {
  const key = getHistoryKey(path, page)
  const history = HistoryMap.get(key)
  if (!history) return
  setGlobalPage(history.page)
  shouldKeepState() || ObjStore.setState(State.Initial)
  await waitForNextFrame()
  ObjStore.set(JSON.parse(JSON.stringify(history.obj)))
  await waitForNextFrame()
  window.scroll({ top: history.scroll })
}

export const hasHistory = (path: string, page?: number) => {
  const key = getHistoryKey(path, page)
  return HistoryMap.has(key)
}

export const clearHistory = (path: string, page?: number) => {
  const key = getHistoryKey(path, page)
  if (hasHistory(path, page)) {
    HistoryMap.delete(key)
    console.log(`clear history: [${key}]`)
  }
}

document.addEventListener(
  "click",
  (e) => {
    let target = e.target as HTMLElement
    let link = target.closest("a")
    let path = link?.getAttribute("href")
    if (path && path.startsWith("/")) {
      clearHistory(decodeURIComponent(path))
    }
  },
  true,
)
