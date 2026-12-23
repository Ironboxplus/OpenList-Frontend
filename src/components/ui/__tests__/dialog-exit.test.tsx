// P1-17: a closing dialog's scrim and panel let go of the pointer at once, but
// a full-window box around the panel did not, and took every click on the
// page until the exit was over.
import { cleanup, render, waitFor } from "@solidjs/testing-library"
import { createSignal } from "solid-js"
import { afterEach, describe, expect, it } from "vitest"
import { Dialog, DialogContent } from "../dialog"

afterEach(cleanup)

/** Elements of the dialog's portal that take clicks over the whole window. */
const windowCovers = (dialog: Element) => {
  const out: HTMLElement[] = []
  for (let el = dialog as HTMLElement | null; el && el !== document.body;) {
    const cls = el.getAttribute("class") ?? ""
    if (/\bfixed\b/.test(cls) && /\binset-0\b/.test(cls)) out.push(el)
    el = el.parentElement
  }
  const scrim = document.querySelector<HTMLElement>('[data-motion="scrim"]')
  if (scrim) out.push(scrim)
  return out.filter((el) => el.style.pointerEvents !== "none")
}

describe("a closing dialog", () => {
  it("takes no clicks while it leaves", async () => {
    const [open, setOpen] = createSignal(true)
    render(() => (
      <Dialog open={open()} onOpenChange={setOpen}>
        <DialogContent>body</DialogContent>
      </Dialog>
    ))
    const dialog = document.querySelector('[role="dialog"]')!
    setOpen(false)
    // still mounted through its exit
    expect(dialog.isConnected).toBe(true)
    expect(windowCovers(dialog)).toEqual([])
    await waitFor(() => expect(dialog.isConnected).toBe(false))
  })

  it("is centred by its own panel, with no box around it", () => {
    render(() => (
      <Dialog open>
        <DialogContent>body</DialogContent>
      </Dialog>
    ))
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.className).toContain("left-[50%]")
    expect(dialog.className).toContain("top-[50%]")
    const parentCls = dialog.parentElement?.getAttribute("class") ?? ""
    expect(parentCls).not.toMatch(/\binset-0\b/)
  })
})
