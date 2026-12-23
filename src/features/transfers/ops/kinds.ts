// Each kind of operation keeps one icon everywhere (tile, drawer, filter
// chips). Its colour is the family of where the data comes from (this
// computer / another storage / the internet; tokens.css --family-*), so a
// handful of colours stay apart for every reader; the icon and the written
// kind name the exact operation, and no state is ever told by a tile.
import {
  TbArrowsMove,
  TbBolt,
  TbCloudDownload,
  TbCloudUpload,
  TbCopy,
  TbFileZip,
  TbRefreshDot,
} from "solid-icons/tb"
import type { IconTypes } from "solid-icons"
import type { Kind } from "../grouping"

export const KINDS: Record<Kind, { icon: IconTypes; color: string }> = {
  upload: { icon: TbCloudUpload, color: "var(--kind-upload)" },
  copy: { icon: TbCopy, color: "var(--kind-copy)" },
  move: { icon: TbArrowsMove, color: "var(--kind-move)" },
  offline: { icon: TbCloudDownload, color: "var(--kind-offline)" },
  decompress: { icon: TbFileZip, color: "var(--kind-decompress)" },
  sync: { icon: TbRefreshDot, color: "var(--kind-sync)" },
  other: { icon: TbBolt, color: "var(--kind-decompress)" },
}

export const KIND_ORDER: readonly Kind[] = [
  "upload",
  "copy",
  "move",
  "offline",
  "decompress",
  "sync",
]

export const isKind = (s: unknown): s is Kind =>
  typeof s === "string" && (KIND_ORDER as readonly string[]).includes(s)
