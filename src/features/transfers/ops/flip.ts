// Rows that change place glide to it (FLIP with a Motion spring) instead of
// jumping, so the eye can follow a task that moved. Measured before Solid
// patches the DOM (createComputed runs ahead of the render) and after it
// (createEffect), then each moved row is played from its old place to zero.
// Off when the user asked the system for less motion (motionLevel()).
import { animate } from "motion"
import { createComputed, createEffect, on, type Accessor } from "solid-js"
import { motionLevel } from "~/platform/motion"

const rows = (el: HTMLElement) =>
  [...el.children].filter(
    (c): c is HTMLElement => c instanceof HTMLElement && !!c.dataset.flip,
  )

/**
 * @param container the list
 * @param order the ids in the order shown
 */
export const createFlip = (
  container: () => HTMLElement | undefined,
  order: Accessor<readonly string[]>,
) => {
  let before = new Map<string, number>()
  const measure = () => {
    const m = new Map<string, number>()
    const el = container()
    if (!el) return m
    for (const row of rows(el))
      m.set(row.dataset.flip!, row.getBoundingClientRect().top)
    return m
  }
  createComputed(
    on(order, () => {
      before = measure()
    }),
  )
  createEffect(
    on(
      order,
      () => {
        if (motionLevel() === "off") return
        const el = container()
        if (!el) return
        const subtle = motionLevel() === "subtle"
        for (const row of rows(el)) {
          const was = before.get(row.dataset.flip!)
          if (was === undefined) continue
          const dy = was - row.getBoundingClientRect().top
          if (Math.abs(dy) < 1) continue
          animate(
            row,
            { y: [dy, 0] },
            {
              type: "spring",
              visualDuration: subtle ? 0.24 : 0.38,
              bounce: subtle ? 0 : 0.18,
            },
          )
        }
      },
      { defer: true },
    ),
  )
}
