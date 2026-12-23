import { createEffect, on, untrack } from "solid-js"
import { objStore, sortObjs, type OrderBy } from "~/store"
import { loadSortState } from "./sort-state"

/**
 * Applies the folder's remembered sort to each listing, and to each page of
 * one, as it arrives. It followed the number of entries alone, so a folder
 * listed after one of the same size (or the same folder listed again) stayed
 * in the storage's order (P1-12). Sorting reorders in place: it changes
 * neither, and does not come back here.
 */
export const followSavedSort = (path: () => string) =>
  createEffect(
    on([() => objStore.objs, () => objStore.objs.length], () => {
      if (objStore.objs.length === 0) return
      const saved = untrack(() => loadSortState(path()))
      if (saved) sortObjs(saved.orderBy as OrderBy, saved.reverse)
    }),
  )
