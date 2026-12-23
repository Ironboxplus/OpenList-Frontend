// P1-12: the remembered sort was applied when the number of entries changed,
// so a folder listed after one of the same size kept the storage's order.
import { createRoot } from "solid-js"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { ObjStore, objStore } from "~/store"
import type { Obj } from "~/types"
import { followSavedSort } from "../saved-sort"
import { saveSortState } from "../sort-state"

const files = (...names: string[]) =>
  names.map(
    (name) =>
      ({
        name,
        size: 0,
        modified: "",
        is_dir: false,
        type: 0,
      }) as unknown as Obj,
  )
const names = () => objStore.objs.map((o) => o.name)

let dispose = () => {}
beforeEach(() => localStorage.clear())
afterEach(() => {
  dispose()
  ObjStore.setListing("/", [], 0)
})

describe("the remembered sort of a folder", () => {
  it("applies to a folder listed after one of the same size", () => {
    let path = "/a"
    dispose = createRoot((d) => {
      followSavedSort(() => path)
      return d
    })
    saveSortState("/b", { orderBy: "name", reverse: true })
    ObjStore.setListing("/a", files("1", "2", "3"), 3)
    expect(names()).toEqual(["1", "2", "3"])
    path = "/b"
    ObjStore.setListing("/b", files("x", "y", "z"), 3)
    expect(names()).toEqual(["z", "y", "x"])
  })

  it("applies again when the same folder is listed again", () => {
    dispose = createRoot((d) => {
      followSavedSort(() => "/c")
      return d
    })
    saveSortState("/c", { orderBy: "name", reverse: true })
    ObjStore.setListing("/c", files("a", "b"), 2)
    expect(names()).toEqual(["b", "a"])
    ObjStore.setListing("/c", files("a", "b"), 2)
    expect(names()).toEqual(["b", "a"])
  })

  it("applies to the next page of a listing", () => {
    dispose = createRoot((d) => {
      followSavedSort(() => "/d")
      return d
    })
    saveSortState("/d", { orderBy: "name", reverse: false })
    ObjStore.setListing("/d", files("m", "c"), 4)
    expect(names()).toEqual(["c", "m"])
  })
})
