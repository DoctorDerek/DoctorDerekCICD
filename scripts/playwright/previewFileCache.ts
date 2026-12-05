import { randomUUID } from "node:crypto"
import { createWriteStream } from "node:fs"
import { unlink } from "node:fs/promises"
import type { IncomingMessage } from "node:http"
import { join } from "node:path"
import { pipeline } from "node:stream/promises"
import type CachePolicy from "http-cache-semantics"
import reusableFilePolicy from "./previewFilePolicy"

type StoredFile = Readonly<{ file: string; policy: CachePolicy }>
type Delivery =
  | { kind: "live"; response: IncomingMessage }
  | { kind: "stored"; entry: StoredFile; reused: boolean }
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
    const policy = reusableFilePolicy(
      request,
      response.statusCode ?? 0,
      response.headers,
    )
    if (!policy) return { kind: "live", response }
    const file = join(directory, randomUUID())
    try {
      await pipeline(response, createWriteStream(file, { flags: "wx" }))
      if (!response.complete) throw new Error("Incomplete Preview file")
    } catch (error) {
      await unlink(file).catch(() => undefined)
      throw error
    }
    return { kind: "stored", entry: { file, policy }, reused: false }
  }

  async function read(
    request: Request,
    fetchFile: FetchFile,
  ): Promise<Delivery> {
    const group: FilesAtUrl = files.get(request.url) ?? { variants: [] }
    files.set(request.url, group)
    for (;;) {
      const entry = group.variants.find(
        ({ policy }) =>
          !policy.stale() && policy.satisfiesWithoutRevalidation(request),
      )
      if (entry) return { kind: "stored", entry, reused: true }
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
        return { kind: "live", response: await fetchFile() }
    }
  }
  return { read, invalidate: (url: string) => files.delete(url) }
}
