import { SeedFormat, SeedHashMatrix } from "~/types"
import type { UploadFileProps } from "~/features/transfers/local-uploads"
export type { UploadFileProps }

export interface UploadSeedOptions {
  formats: SeedFormat[]
  hash_matrix: SeedHashMatrix
  piece_size: number
}

export const seedUploadHeaders = (
  options?: UploadSeedOptions,
): Record<string, string> => {
  if (!options?.formats.length) return {}
  return {
    "X-Seed-Sidecars": options.formats.join(","),
    "X-Seed-Hash-Matrix": encodeURIComponent(
      JSON.stringify(options.hash_matrix),
    ),
    "X-Seed-Piece-Size": String(options.piece_size),
  }
}

export const StatusBadge = {
  pending: "secondary",
  hashing: "warning",
  uploading: "info",
  backending: "info",
  success: "success",
  error: "danger",
  canceled: "secondary",
} as const
export type SetUpload = (key: keyof UploadFileProps, value: any) => void

/** The files of one drop or pick: they are one operation to the user. */
export interface UploadBatch {
  id: string
  /** The folder picked, or the file(s). */
  name: string
  /** Where the batch reads from on the server; a browser upload has none. */
  root?: string
}

export interface UploadExtra {
  /** Stops the upload (Cancel on the transfers page or the upload panel). */
  signal?: AbortSignal
  batch?: UploadBatch
}

/**
 * The batch, for a server that keeps uploads as tasks (As-Task): OP groups
 * the tasks of one batch by these (TaskInfo.group_id / group_name /
 * group_root). URL-encoded like File-Path; an older server ignores them.
 */
export const batchUploadHeaders = (
  asTask: boolean,
  batch?: UploadBatch,
): Record<string, string> => {
  if (!asTask || !batch) return {}
  const h: Record<string, string> = {
    "File-Batch-Id": encodeURIComponent(batch.id),
    "File-Batch-Name": encodeURIComponent(batch.name),
  }
  if (batch.root) h["File-Batch-Root"] = encodeURIComponent(batch.root)
  return h
}

export type Upload = (
  uploadPath: string,
  file: File,
  setUpload: SetUpload,
  asTask: boolean,
  overwrite: boolean,
  rapid: boolean,
  seedOptions?: UploadSeedOptions,
  extra?: UploadExtra,
) => Promise<Error | undefined>
