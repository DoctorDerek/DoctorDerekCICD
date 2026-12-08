import { mkdtemp, readdir, rm } from "node:fs/promises"
import { IncomingMessage } from "node:http"
import { Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import CachePolicy from "http-cache-semantics"
import { afterEach, expect, it, vi } from "vitest"
import createPreviewFileCache from "@/scripts/playwright/previewFileCache"
import previewFilePolicy, {
  endToEndHeaders,
  requestBypassReason,
  staticFileKind,
} from "@/scripts/playwright/previewFilePolicy"

afterEach(() => vi.restoreAllMocks())
it("classifies files the browser can use and keeps ordinary application routes live", () => {
  const kinds = [
    "/_next/image",
    "/roster.webp",
    "/characters.pack",
    "/entry.mjs",
    "/app.css",
    "/brand.woff2",
    "/engine.wasm",
    "/_next/static/artifact",
    "/dress",
    "/api/profile",
  ].map(staticFileKind)
  expect(kinds).toEqual([
    "image",
    "image",
    "pack",
    "javascript",
    "css",
    "font",
    "other-static",
    "other-static",
    "pass-through",
    "pass-through",
  ])
})
it("preserves only end-to-end fields and requires explicit, compatible public caching metadata", () => {
  expect(
    endToEndHeaders({ "x-present": "yes", "x-absent": undefined }),
  ).toEqual({ "x-present": "yes" })
  expect(
    endToEndHeaders({
      connection: "Keep-Alive, X-One-Hop",
      "x-one-hop": "remove",
      accept: "image/webp",
    }),
  ).toEqual({ accept: "image/webp" })
  const read = {
    method: "GET",
    url: "https://unit.example/art.webp",
    headers: {},
  }
  const imageRead = {
    ...read,
    share: true,
    kind: staticFileKind("/art.webp"),
    transferEncoding: undefined,
  } as const
  expect(
    requestBypassReason({ ...imageRead, headers: { "content-length": "0" } }),
  ).toBeUndefined()
  expect(
    requestBypassReason({ ...imageRead, headers: { "content-length": "8" } }),
  ).toBe("request-body")
  expect(
    requestBypassReason({ ...imageRead, headers: { pragma: "no-cache" } }),
  ).toBe("request-cache-control")
  const image = { "content-type": "image/webp" }
  const fresh = { "cache-control": "public,max-age=120" }
  for (const [headers, reason] of [
    [image, "no-shared-directive"],
    [fresh, "missing-type"],
    [{ ...image, ...fresh, "content-range": "bytes 0-3/8" }, "content-range"],
    [{ ...image, ...fresh, vary: "X-Forwarded-For" }, "unsafe-vary"],
    [{ ...image, ...fresh, vary: "Forwarded" }, "unsafe-vary"],
  ] as const)
    expect(previewFilePolicy(read, 200, headers)).toBe(reason)
  expect(
    previewFilePolicy(read, 200, {
      "cache-control": "s-maxage=60",
      "content-type": "image/webp",
    }),
  ).toBeInstanceOf(CachePolicy)
  expect(
    previewFilePolicy(
      { ...read, headers: { "cache-control": "min-fresh=600" } },
      200,
      { ...fresh, ...image },
    ),
  ).toBe("requires-revalidation")
})
it("never retains an incomplete response and reacquires an expired representation", async () => {
  const dir = await mkdtemp(join(tmpdir(), "preview-cache-case-"))
  const cache = createPreviewFileCache(dir)
  const key = {
    method: "GET",
    url: "https://unit.example/art.webp",
    headers: {},
  }
  const connections: Socket[] = []
  function response(data: string, complete = true, status?: number) {
    const socket = new Socket()
    connections.push(socket)
    const message = new IncomingMessage(socket)
    message.statusCode = status
    message.headers = {
      "content-type": "image/webp",
      "cache-control": "public,max-age=1",
    }
    message.complete = complete
    message.push(data)
    message.push(null)
    return Promise.resolve(message)
  }
  let now = Date.now()
  vi.spyOn(Date, "now").mockImplementation(() => now)
  try {
    expect((await cache.read(key, () => response("no status"))).kind).toBe(
      "live",
    )
    await expect(
      cache.read(key, () => response("incomplete", false, 200)),
    ).rejects.toThrow("Incomplete Preview file")
    expect(await readdir(dir)).toEqual([])
    const acquire = vi.fn(() => response("ok", true, 200))
    expect(await cache.read(key, acquire)).toMatchObject({
      kind: "stored",
      decision: "stored",
    })
    expect(await cache.read(key, acquire)).toMatchObject({
      kind: "stored",
      decision: "hit",
    })
    now += 2000
    expect(await cache.read(key, acquire)).toMatchObject({
      kind: "stored",
      decision: "stored",
    })
    expect(acquire).toHaveBeenCalledTimes(2)
  } finally {
    for (const socket of connections) socket.destroy()
    await rm(dir, { recursive: true, force: true })
  }
})
