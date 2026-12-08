import { randomUUID } from "node:crypto"
import { createWriteStream } from "node:fs"
import { rm } from "node:fs/promises"
import type { IncomingMessage } from "node:http"
import { join } from "node:path"
import type CachePolicy from "http-cache-semantics"
import previewFilePolicy, { type ResponseBypass } from "./previewFilePolicy"
import transferPreviewBytes, { PreviewTransferError } from "./previewTransfer"

type StoredFile = Readonly<{ file: string; policy: CachePolicy }>
export type Delivery =
  | {
      kind: "live"
      response: IncomingMessage
      decision: ResponseBypass | "unshared-after-wait"
    }
  | { kind: "stored"; entry: StoredFile; decision: "stored" | "joined" | "hit" }
type Request = CachePolicy.HttpRequest & { url: string }
type FetchFile = () => Promise<IncomingMessage>

export default function createPreviewFileCache(directory: string) {
  type FilesAtUrl = { variants: StoredFile[]; pending?: Promise<Delivery> }
  const files = new Map<string, FilesAtUrl>()

  async function acquire(
    request: Request,
    fetchFile: FetchFile,
  ): Promise<Delivery> {
    const response = await fetchFile()
    const policy = previewFilePolicy(
      request,
      response.statusCode ?? 0,
      response.headers,
    )
    if (typeof policy === "string")
      return { kind: "live", response, decision: policy }
    const file = join(directory, randomUUID())
    try {
      await transferPreviewBytes(
        response,
        createWriteStream(file, { flags: "wx" }),
        "upstream-read",
        "cache-write",
      )
      if (!response.complete)
        throw new PreviewTransferError(
          "upstream-incomplete",
          "Incomplete Preview file",
        )
    } catch (error) {
      await rm(file, { force: true })
      throw error
    }
    return { kind: "stored", entry: { file, policy }, decision: "stored" }
  }

  async function read(
    request: Request,
    fetchFile: FetchFile,
  ): Promise<Delivery> {
    const group: FilesAtUrl = files.get(request.url) ?? { variants: [] }
    files.set(request.url, group)
    let waitedFor: StoredFile | undefined
    for (;;) {
      const entry = group.variants.find(
        ({ policy }) =>
          !policy.stale() && policy.satisfiesWithoutRevalidation(request),
      )
      if (entry)
        return {
          kind: "stored",
          entry,
          decision: entry === waitedFor ? "joined" : "hit",
        }
      if (!group.pending) {
        group.pending = acquire(request, fetchFile)
          .then((result) => {
            if (result.kind === "stored") {
              group.variants = group.variants.filter(
                ({ policy }) => !policy.stale(),
              )
              group.variants.push(result.entry)
            }
            return result
          })
          .finally(() => {
            group.pending = undefined
          })
        return group.pending
      }
      const result = await group.pending
      if (result.kind === "live")
        return {
          kind: "live",
          response: await fetchFile(),
          decision: "unshared-after-wait",
        }
      waitedFor = result.entry
    }
  }
  return { read, invalidate: (url: string) => files.delete(url) }
}
