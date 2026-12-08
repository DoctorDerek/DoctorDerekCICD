import type { IncomingHttpHeaders } from "node:http"
import type { Readable, Writable } from "node:stream"
import { pipeline } from "node:stream/promises"
import type { staticFileKind } from "./previewFilePolicy"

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

const networkCodes = [
  "ECONNRESET",
  "EPIPE",
  "ETIMEDOUT",
  "ECONNREFUSED",
  "ENOTFOUND",
  "EAI_AGAIN",
  "EHOSTUNREACH",
  "ENETUNREACH",
] as const
const methods = ["GET", "HEAD", "POST", "OPTIONS"] as const
const destinations = [
  "document",
  "empty",
  "script",
  "style",
  "image",
  "font",
  "worker",
] as const

export function upstreamErrorSample(
  error: unknown,
  context: {
    kind: ReturnType<typeof staticFileKind>
    method: string | undefined
    destination: IncomingHttpHeaders["sec-fetch-dest"]
    reusedSocket: boolean
    clientClosed: boolean
    started: number
  },
) {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? error.code
      : undefined
  return {
    failedAt: new Date().toISOString(),
    elapsedMs: Math.round(performance.now() - context.started),
    kind: context.kind,
    method: methods.find((value) => value === context.method) ?? "other",
    destination:
      destinations.find((value) => value === context.destination) ?? "other",
    code:
      error instanceof PreviewTransferError &&
      error.reason === "upstream-timeout"
        ? error.reason
        : (networkCodes.find((value) => value === code) ?? "other"),
    reusedSocket: context.reusedSocket,
    clientClosed: context.clientClosed,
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
