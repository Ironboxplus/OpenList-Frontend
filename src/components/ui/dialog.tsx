// Copied from shadcn-solid (hngngn/shadcn-solid) tag shadcn-solid@0.7.0
// (commit 08b8ce27d80b289fe983051a14541ff53e08d9cb), registry/frameworks/tailwindcss/.
// The CLI is not used offline-first; imports were adapted to this repo's alias.
import { cn } from "~/utils/cn"
import * as DialogPrimitive from "@kobalte/core/dialog"
import type { PolymorphicProps } from "@kobalte/core/polymorphic"
import type { ComponentProps, JSX, ParentProps, ValidComponent } from "solid-js"
import { Show, splitProps } from "solid-js"
import {
  createPresence,
  overlayMotion,
  scrimMotion,
  type PartMotion,
} from "~/platform/motion"
import { withRef } from "./overlay-presence"

/**
 * Kobalte keeps the content mounted (forceMount); our presence decides when it
 * leaves, after its Motion exit (platform/motion/presence.ts). Sheets, menus,
 * dropdowns, popovers and tooltips are built the same way.
 */
export const Dialog = ((props: DialogPrimitive.DialogRootProps) => (
  <DialogPrimitive.Root forceMount {...props} />
)) as typeof DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger

type DialogOverlayProps = DialogPrimitive.DialogOverlayProps & {
  class?: string
  ref?: unknown
}

export const DialogOverlay = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, DialogOverlayProps>,
) => {
  const [local, rest] = splitProps(props as DialogOverlayProps, ["class"])

  return (
    <DialogPrimitive.Overlay
      data-motion="scrim"
      class={cn(
        "fixed inset-0 z-[1500] bg-background/80 backdrop-blur-sm",
        local.class,
      )}
      {...rest}
    />
  )
}

/**
 * The portal of a dialog-like overlay (dialog, sheet, palette): mounted while
 * open and through its exit; `panel` and `scrim` animate its two parts.
 */
export const DialogPresence = (props: {
  panel: PartMotion
  scrim: PartMotion
  children: (refs: {
    panel: (el: HTMLElement) => void
    scrim: (el: HTMLElement) => void
  }) => JSX.Element
}) => {
  const ctx = DialogPrimitive.useDialogContext()
  const p = createPresence(ctx.isOpen)
  return (
    <Show when={p.present()}>
      <DialogPrimitive.Portal>
        {props.children({
          panel: p.part(props.panel),
          scrim: p.part(props.scrim),
        })}
      </DialogPrimitive.Portal>
    </Show>
  )
}

/** The X of dialogs and sheets: 32px to click around a 16px icon. */
export const DialogCloseButton = (props: { class?: string }) => (
  <DialogPrimitive.CloseButton
    class={cn(
      "absolute right-2 top-2 inline-flex size-9 items-center justify-center rounded-sm bg-transparent text-foreground opacity-70 ring-offset-background transition-[opacity,box-shadow] hover:opacity-100 outline-none! focus-visible:ring-[1.5px] focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none",
      props.class,
    )}
  >
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" class="h-4 w-4">
      <path
        fill="none"
        stroke="currentColor"
        stroke-linecap="round"
        stroke-linejoin="round"
        stroke-width="2"
        d="M18 6L6 18M6 6l12 12"
      />
    </svg>
    <span class="sr-only">Close</span>
  </DialogPrimitive.CloseButton>
)

type DialogContentProps = ParentProps<
  DialogPrimitive.DialogContentProps & {
    class?: string
    /** The X in the corner; on by default. */
    showClose?: boolean
    ref?: unknown
  }
>

export const DialogContent = <T extends ValidComponent = "div">(
  props: PolymorphicProps<T, DialogContentProps>,
) => {
  const [local, rest] = splitProps(props as DialogContentProps, [
    "class",
    "children",
    "showClose",
    "ref",
  ])

  return (
    <DialogPresence
      panel={overlayMotion("dialog")}
      scrim={scrimMotion("dialog")}
    >
      {(refs) => (
        <>
          <DialogOverlay ref={refs.scrim} />
          {/* P1-17: no full-window box around the panel (it centres itself):
              such a box, not one of the presence's parts, kept taking the
              clicks through the exit, after the scrim and panel let go. */}
          <DialogPrimitive.Content
            data-motion="dialog"
            ref={withRef(refs.panel, local.ref)}
            class={cn(
              "fixed left-[50%] top-[50%] z-[1500] grid max-h-[calc(100dvh-2rem)] w-full max-w-lg translate-x-[-50%] overflow-y-auto translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg sm:rounded-lg md:w-full",
              local.class,
            )}
            {...rest}
          >
            {local.children}
            <Show when={local.showClose !== false}>
              <DialogCloseButton />
            </Show>
          </DialogPrimitive.Content>
        </>
      )}
    </DialogPresence>
  )
}

type DialogTitleProps = DialogPrimitive.DialogTitleProps & {
  class?: string
}

export const DialogTitle = <T extends ValidComponent = "h2">(
  props: PolymorphicProps<T, DialogTitleProps>,
) => {
  const [local, rest] = splitProps(props as DialogTitleProps, ["class"])

  return (
    <DialogPrimitive.Title
      class={cn("text-lg font-semibold text-foreground", local.class)}
      {...rest}
    />
  )
}

type DialogDescriptionProps = DialogPrimitive.DialogDescriptionProps & {
  class?: string
}

export const DialogDescription = <T extends ValidComponent = "p">(
  props: PolymorphicProps<T, DialogDescriptionProps>,
) => {
  const [local, rest] = splitProps(props as DialogDescriptionProps, ["class"])

  return (
    <DialogPrimitive.Description
      class={cn("text-sm text-muted-foreground", local.class)}
      {...rest}
    />
  )
}

export const DialogHeader = (props: ComponentProps<"div">) => {
  const [local, rest] = splitProps(props, ["class"])
  return (
    <div
      class={cn(
        "flex flex-col space-y-2 text-center sm:text-left",
        local.class,
      )}
      {...rest}
    />
  )
}

export const DialogFooter = (props: ComponentProps<"div">) => {
  const [local, rest] = splitProps(props, ["class"])
  return (
    <div
      class={cn(
        "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
        local.class,
      )}
      {...rest}
    />
  )
}
