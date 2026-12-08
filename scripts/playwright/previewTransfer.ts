import type { Readable, Writable } from "node:stream"
import { pipeline } from "node:stream/promises"

type ReadFailure = "upstream-read" | "cache-read"
type WriteFailure = "cache-write" | "client-write"
type TransferFailure =
  | ReadFailure
  | WriteFailure
  | "client-closed"
  | "identity"
  | "upstream-timeout"
  | "upstream-incomplete"
  | "transfer"

export class PreviewTransferError extends Error {
  readonly reason: TransferFailure

  constructor(reason: TransferFailure, message: string = reason) {
    super(message)
    this.reason = reason
  }
}

export default async function transferPreviewBytes(
  source: Readable,
  destination: Writable,
  read: ReadFailure,
  write: WriteFailure,
) {
  let first: TransferFailure | undefined
  const sourceError = () => {
    first ??= read
  }
  const sourceClosed = () => {
    if (!source.readableEnded) sourceError()
  }
  const destinationError = () => {
    first ??= write
  }
  const destinationClosed = () => {
    if (!destination.writableFinished)
      first ??= write === "client-write" ? "client-closed" : write
  }
  if (destination.destroyed) destinationClosed()
  source.once("error", sourceError)
  source.once("close", sourceClosed)
  destination.once("error", destinationError)
  destination.once("close", destinationClosed)
  try {
    await pipeline(source, destination)
  } catch {
    throw new PreviewTransferError(first ?? "transfer")
  } finally {
    source.off("error", sourceError)
    source.off("close", sourceClosed)
    destination.off("error", destinationError)
    destination.off("close", destinationClosed)
  }
}
