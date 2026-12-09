import { createReadStream } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import {
  createServer,
  request as requestHttp,
  type IncomingHttpHeaders,
  type IncomingMessage,
  type ServerResponse,
} from "node:http"
import { request as requestHttps } from "node:https"
import { tmpdir } from "node:os"
import { join } from "node:path"
import createPreviewFileCache, { type Delivery } from "./previewFileCache"
import {
  endToEndHeaders,
  requestBypassReason,
  staticFileKind,
} from "./previewFilePolicy"
import transferPreviewBytes, {
  PreviewTransferError,
  upstreamErrorSample,
} from "./previewTransfer"

export const PREVIEW_READ_TIMEOUT_MS = 60_000
const MAX_UPSTREAM_ERROR_SAMPLES = 64

export function isVercelPreview(deployment: URL) {
  return (
    deployment.protocol === "https:" &&
    deployment.hostname.endsWith(".vercel.app") &&
    !deployment.port &&
    deployment.href === deployment.origin + "/"
  )
}
type CacheDecision =
  | Delivery["decision"]
  | NonNullable<ReturnType<typeof requestBypassReason>>
  | "acquisition-failed"

type FailureReason =
  | PreviewTransferError["reason"]
  | "during-shutdown"
  | "client-upload"
  | "acquisition"
  | "response"

export type FileTraffic = {
  kind: ReturnType<typeof staticFileKind>
  requests: number
  upstream: number
  upstreamGets: number
  reused: number
  failures: number
  decisions: Partial<Record<CacheDecision, number>>
  failureReasons: Partial<Record<FailureReason, number>>
}

export default async function servePreviewFiles(options: {
  deployment: URL
  identity?: () => Promise<string>
  share: boolean
}) {
  const { deployment, identity, share } = options
  const protectedHost = isVercelPreview(deployment)
  const localFixture =
    deployment.protocol === "http:" &&
    deployment.hostname === "127.0.0.1" &&
    !identity
  if (
    (!protectedHost && !localFixture) ||
    deployment.href !== deployment.origin + "/"
  )
    throw new Error(
      "Expected one Vercel Preview origin or an uncredentialed loopback fixture",
    )

  const directory = await mkdtemp(join(tmpdir(), "playwright-preview-"))
  const cache = createPreviewFileCache(directory)
  const traffic = new Map<string, FileTraffic>()
  const upstreamErrorSamples: ReturnType<typeof upstreamErrorSample>[] = []
  const active = new Set<Promise<void>>()
  const shutdown = new AbortController()
  const server = createServer((request, response) => {
    const done = serve(request, response)
      .catch(() => {
        if (!response.headersSent)
          response.writeHead(502, { "cache-control": "no-store" }).end()
        else response.destroy()
      })
      .finally(() => active.delete(done))
    active.add(done)
  })
  let local: URL
  try {
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject)
      server.listen(0, "127.0.0.1", () => {
        server.off("error", reject)
        resolve()
      })
    })
    const address = server.address()
    if (!address || typeof address === "string")
      throw new Error("Missing Preview listener address")
    local = new URL("http://127.0.0.1:" + address.port)
  } catch (error) {
    server.close()
    await rm(directory, { recursive: true, force: true })
    throw error
  }

  async function serve(request: IncomingMessage, response: ServerResponse) {
    const { method, url: target } = request
    if (
      request.headers.host !== local.host ||
      !method ||
      !target?.startsWith("/") ||
      target.startsWith("//") ||
      target.includes("\\") ||
      request.headers["sec-fetch-site"] === "cross-site" ||
      (request.headers.origin && request.headers.origin !== local.origin)
    ) {
      response.writeHead(403, { "cache-control": "no-store" }).end()
      return
    }
    const url = new URL(deployment.origin + target)
    const kind = staticFileKind(url.pathname)
    const key = kind === "pass-through" ? kind : target
    const counts: FileTraffic = traffic.get(key) ?? {
      kind,
      requests: 0,
      upstream: 0,
      upstreamGets: 0,
      reused: 0,
      failures: 0,
      decisions: {},
      failureReasons: {},
    }
    traffic.set(key, counts)
    counts.requests++
    const headers: IncomingHttpHeaders = endToEndHeaders(request.headers)
    for (const name of Object.keys(headers)) {
      if (
        name.startsWith("x-vercel-") ||
        name.startsWith("x-forwarded-") ||
        name === "forwarded"
      )
        delete headers[name]
    }
    headers.host = deployment.host
    if (headers.origin === local.origin) headers.origin = deployment.origin
    if (headers.referer?.startsWith(local.origin + "/"))
      headers.referer =
        deployment.origin + headers.referer.slice(local.origin.length)
    const fileRequest = { method, url: url.href, headers }
    function interruptionReason() {
      if (shutdown.signal.aborted) return "during-shutdown"
      if (request.destroyed && !request.complete) return "client-upload"
    }
    async function fetchFile() {
      const upstreamHeaders = { ...headers }
      if (protectedHost) upstreamHeaders["x-vercel-skip-toolbar"] = "1"
      if (identity) {
        try {
          upstreamHeaders["x-vercel-trusted-oidc-idp-token"] = await identity()
        } catch {
          throw new PreviewTransferError("identity")
        }
      }
      counts.upstream++
      if (method === "GET") counts.upstreamGets++
      const started = performance.now()
      const { promise, resolve, reject } =
        Promise.withResolvers<IncomingMessage>()
      const send = deployment.protocol === "https:" ? requestHttps : requestHttp
      const upstream = send(
        url,
        {
          method,
          headers: upstreamHeaders,
          signal: shutdown.signal,
          timeout: PREVIEW_READ_TIMEOUT_MS,
        },
        resolve,
      )
      upstream.on("error", reject)
      upstream.once("timeout", () =>
        upstream.destroy(new PreviewTransferError("upstream-timeout")),
      )
      if (
        request.headers["content-length"] ||
        request.headers["transfer-encoding"]
      ) {
        request.once("aborted", () => upstream.destroy())
        request.pipe(upstream)
      } else upstream.end()
      try {
        return await promise
      } catch (error) {
        if (
          !interruptionReason() &&
          upstreamErrorSamples.length < MAX_UPSTREAM_ERROR_SAMPLES
        ) {
          upstreamErrorSamples.push(
            upstreamErrorSample(error, {
              kind,
              method,
              destination: request.headers["sec-fetch-dest"],
              reusedSocket: upstream.reusedSocket,
              clientClosed: response.destroyed,
              started,
            }),
          )
        }
        throw error
      }
    }
    const bypass = requestBypassReason({
      ...fileRequest,
      share,
      kind,
      transferEncoding: request.headers["transfer-encoding"],
    })
    function recordDecision(decision: CacheDecision) {
      counts.decisions[decision] = (counts.decisions[decision] ?? 0) + 1
    }
    let stage: FailureReason = "acquisition"
    try {
      const delivery = bypass
        ? ({
            kind: "live",
            decision: bypass,
            response: await fetchFile(),
          } as const)
        : await cache.read(fileRequest, fetchFile)
      stage = "response"
      recordDecision(delivery.decision)
      let outgoing: IncomingHttpHeaders
      if (delivery.kind === "stored") {
        if (delivery.decision !== "stored") counts.reused++
        outgoing = delivery.entry.policy.responseHeaders()
      } else {
        outgoing = endToEndHeaders(delivery.response.headers)
        const upstreamStatus = delivery.response.statusCode ?? 502
        if (
          !["GET", "HEAD", "OPTIONS", "TRACE"].includes(method) &&
          upstreamStatus >= 200 &&
          upstreamStatus < 400
        ) {
          cache.invalidate(url.href)
          for (const location of [
            outgoing.location,
            outgoing["content-location"],
          ]) {
            const affected =
              typeof location === "string" ? URL.parse(location, url) : null
            if (affected?.origin === deployment.origin)
              cache.invalidate(affected.href)
          }
        }
        if (outgoing.location) {
          const redirect = new URL(outgoing.location, url)
          if (redirect.origin === deployment.origin)
            outgoing.location =
              redirect.pathname + redirect.search + redirect.hash
        }
      }
      if (outgoing["access-control-allow-origin"] === deployment.origin)
        outgoing["access-control-allow-origin"] = local.origin
      const status =
        delivery.kind === "stored" ? 200 : (delivery.response.statusCode ?? 502)
      response.writeHead(status, outgoing)
      await transferPreviewBytes(
        delivery.kind === "stored"
          ? createReadStream(delivery.entry.file)
          : delivery.response,
        response,
        delivery.kind === "stored" ? "cache-read" : "upstream-read",
        "client-write",
      )
    } catch (error) {
      if (stage === "acquisition")
        recordDecision(bypass ?? "acquisition-failed")
      stage =
        interruptionReason() ??
        (error instanceof PreviewTransferError ? error.reason : stage)
      counts.failures++
      counts.failureReasons[stage] = (counts.failureReasons[stage] ?? 0) + 1
      throw error
    }
  }

  return {
    origin: local.origin,
    traffic,
    upstreamErrorSamples,
    async close() {
      const closed = new Promise<void>((resolve) =>
        server.close(() => resolve()),
      )
      shutdown.abort()
      server.closeAllConnections()
      await closed
      await Promise.allSettled(active)
      await rm(directory, { recursive: true, force: true })
    },
  }
}
