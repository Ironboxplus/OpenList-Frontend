// A row says "the context menu is for me" when it is right-clicked; the menu's
// trigger, which sees the same event afterwards, opens only if one did. (Rows
// are not all `.viselect-item`s, and a blank spot must not open the row menu.)
//
// P1-15: the trigger asked for `.viselect-item` instead, which the waterfall's
// cards are not, so their right click never opened the menu.
let pending = false

export const markMenuTarget = () => {
  pending = true
}

/** Whether a row claimed the event being handled; resets for the next one. */
export const takeMenuTarget = () => {
  const claimed = pending
  pending = false
  return claimed
}

/**
 * The menu trigger's own `contextmenu` handler: the menu opens for a row that
 * claimed the click, and elsewhere neither it nor the browser's menu does.
 */
export const keepRowMenu = (e: MouseEvent) => {
  if (!takeMenuTarget()) e.preventDefault()
}
