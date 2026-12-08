import { mkdtemp, readdir, rm } from "node:fs/promises"
import { IncomingMessage } from "node:http"
import { Socket } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, expect, it, vi } from "vitest"
import createPreviewFileCache from "@/scripts/playwright/previewFileCache"
import reusableFilePolicy, {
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
  expect(
    requestBypassReason({ ...read, headers: { "content-length": "0" } }),
  ).toBeUndefined()
  expect(
    requestBypassReason({ ...read, headers: { "content-length": "8" } }),
  ).toBe("request-body")
  expect(
    requestBypassReason({ ...read, headers: { pragma: "no-cache" } }),
  ).toBe("request-cache-control")
  for (const headers of [
    { "content-type": "image/webp" },
    { "cache-control": "public,max-age=120" },
    {
      "cache-control": "public,max-age=120",
      "content-type": "image/webp",
      "content-range": "bytes 0-3/8",
    },
    {
      "cache-control": "public,max-age=120",
      "content-type": "image/webp",
      vary: "X-Forwarded-For",
    },
    {
      "cache-control": "public,max-age=120",
      "content-type": "image/webp",
      vary: "Forwarded",
    },
  ])
    expect(reusableFilePolicy(read, 200, headers)).toBeUndefined()
  expect(
    reusableFilePolicy(read, 200, {
      "cache-control": "s-maxage=60",
      "content-type": "image/webp",
    }),
  ).toBeDefined()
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
      reused: false,
    })
    expect(await cache.read(key, acquire)).toMatchObject({
      kind: "stored",
      reused: true,
    })
    now += 2000
    expect(await cache.read(key, acquire)).toMatchObject({
      kind: "stored",
      reused: false,
    })
    expect(acquire).toHaveBeenCalledTimes(2)
  } finally {
    for (const socket of connections) socket.destroy()
    await rm(dir, { recursive: true, force: true })
  }
})
