import {
  createServer,
  request as httpRequest,
  Server,
  type IncomingMessage,
  type RequestListener,
  type RequestOptions,
} from "node:http"
import { once } from "node:events"
import type { Socket } from "node:net"
import { text } from "node:stream/consumers"
import { afterEach, expect, it, vi } from "vitest"
import { listen, stop } from "@/__tests__/fixtures/shared-preview/loopback"
import servePreviewFiles, {
  PREVIEW_READ_TIMEOUT_MS,
} from "@/scripts/playwright/servePreviewFiles"

const transport = vi.hoisted(() => ({
  upstream: "",
  omitStatus: false,
  onSocket: vi.fn<(socket: Socket) => void>(),
}))
vi.mock("node:https", () => ({
  request: (
    url: URL,
    options: RequestOptions,
    listener: (message: IncomingMessage) => void,
  ) => {
    if (!transport.upstream) throw new Error("No loopback transport configured")
    const request = httpRequest(
      new URL(url.pathname + url.search, transport.upstream),
      options,
      (message) => {
        if (transport.omitStatus) message.statusCode = undefined
        listener(message)
      },
    )
    request.once("socket", transport.onSocket)
    return request
  },
}))
const release: Array<() => Promise<void>> = []
async function counted(handler: RequestListener) {
  const upstream = createServer(handler)
  const origin = await listen(upstream)
  release.push(() => stop(upstream))
  return origin
}
afterEach(async () => {
  vi.restoreAllMocks()
  transport.upstream = ""
  transport.omitStatus = false
  transport.onSocket.mockReset()
  for (const finish of release.splice(0).reverse()) await finish()
})

it("sends the parent identity to the selected Preview, translates same-origin browser metadata, and retains a complete response", async () => {
  const seen: object[] = []
  const local = await counted((request, response) => {
    seen.push(request.headers)
    response
      .writeHead(200, {
        "content-type": "application/json",
        "cache-control": "public,max-age=60",
        "access-control-allow-origin": "https://fixture.vercel.app",
      })
      .end("finished")
  })
  transport.upstream = local.origin
  const identity = vi.fn(async () => "synthetic-job-identity")
  const server = await servePreviewFiles({
    deployment: new URL("https://fixture.vercel.app"),
    share: true,
    identity,
  })
  release.push(server.close)
  for (let i = 0; i < 2; i++) {
    const response = await fetch(server.origin + "/asset.json", {
      headers: {
        origin: server.origin,
        referer: server.origin + "/play",
        "x-vercel-skip-toolbar": "0",
        "x-forwarded-proto": "http",
        forwarded: "fixture",
      },
    })
    expect(await response.text()).toBe("finished")
    expect(response.headers.get("access-control-allow-origin")).toBe(
      server.origin,
    )
  }
  expect(identity).toHaveBeenCalledOnce()
  expect(seen).toHaveLength(1)
  expect(seen[0]).toMatchObject({
    host: "fixture.vercel.app",
    origin: "https://fixture.vercel.app",
    referer: "https://fixture.vercel.app/play",
    "x-vercel-skip-toolbar": "1",
    "x-vercel-trusted-oidc-idp-token": "synthetic-job-identity",
  })
  expect(seen[0]).not.toHaveProperty("forwarded")
  expect(seen[0]).not.toHaveProperty("x-forwarded-proto")
  const unrelated = await fetch(server.origin + "/asset.json", {
    headers: { origin: "https://unrelated.example" },
  })
  expect(unrelated.status).toBe(403)
  expect(identity).toHaveBeenCalledOnce()
})

it("keeps shared Preview authentication on the selected origin when feedback loads elsewhere", async () => {
  const feedbackHeaders: { skip: boolean; authenticated: boolean }[] = []
  const feedback = await counted((request, response) => {
    feedbackHeaders.push({
      skip: request.headers["x-vercel-skip-toolbar"] === "1",
      authenticated: "x-vercel-trusted-oidc-idp-token" in request.headers,
    })
    response.writeHead(204).end()
  })
  const authenticatedRequests: boolean[] = []
  const preview = await counted((request, response) => {
    authenticatedRequests.push(
      request.headers["x-vercel-trusted-oidc-idp-token"] === "fixture-only",
    )
    response
      .writeHead(302, { location: new URL("/feedback.js", feedback).href })
      .end()
  })
  transport.upstream = preview.origin
  const source = await servePreviewFiles({
    deployment: new URL("https://fixture.vercel.app"),
    identity: async () => "fixture-only",
    share: true,
  })
  release.push(source.close)
  const response = await fetch(source.origin + "/feedback", {
    headers: { "x-vercel-skip-toolbar": "1" },
  })
  expect(response.status).toBe(204)
  expect(authenticatedRequests).toEqual([true])
  expect(feedbackHeaders).toEqual([{ skip: true, authenticated: false }])
})

it("keeps document and failed-write responses live and invalidates the same-deployment representations named by a successful write", async () => {
  let revision = 0
  const origin = await counted((req, res) => {
    if (req.method === "POST") {
      if (req.url === "/failed") {
        res.writeHead(400).end()
        return
      }
      revision++
      res
        .writeHead(201, {
          "content-location": "/one.json",
          location: "/two.json",
        })
        .end()
      return
    }
    if (req.url === "/redirect") {
      res
        .writeHead(302, { location: "https://different.example/finished" })
        .end()
      return
    }
    res
      .writeHead(200, {
        "cache-control": "public,max-age=60",
        "content-type": "application/json",
      })
      .end(String(revision))
  })
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  const read = async (path: string) =>
    (await fetch(server.origin + path)).text()
  for (const path of ["/one.json", "/two.json"])
    expect(await read(path)).toBe("0")
  expect(
    (await fetch(server.origin + "/failed", { method: "POST" })).status,
  ).toBe(400)
  expect(await read("/one.json")).toBe("0")
  expect(
    (await fetch(server.origin + "/update", { method: "POST" })).status,
  ).toBe(201)
  for (const path of ["/one.json", "/two.json"])
    expect(await read(path)).toBe("1")
  const redirect = await fetch(server.origin + "/redirect", {
    redirect: "manual",
  })
  expect(redirect.headers.get("location")).toBe(
    "https://different.example/finished",
  )
  expect(await read("/document")).toBe("1")
  expect(await read("/document")).toBe("1")
  expect(server.traffic.get("pass-through")?.reused).toBe(0)
})

it("sets the Preview timeout on a new socket before it connects", async () => {
  const origin = await counted((_request, response) => response.end("ready"))
  transport.upstream = origin.origin
  const server = await servePreviewFiles({
    deployment: new URL("https://fixture.vercel.app/"),
    share: true,
  })
  release.push(server.close)
  let connectingTimeout: number | undefined
  transport.onSocket.mockImplementationOnce((socket) => {
    if (socket.connecting) connectingTimeout = socket.timeout
  })
  expect(await (await fetch(server.origin)).text()).toBe("ready")
  expect(connectingTimeout).toBe(PREVIEW_READ_TIMEOUT_MS)
  expect(transport.onSocket).toHaveBeenCalledOnce()
})

it("returns a gateway error when the upstream supplies no status or times out", async () => {
  const origin = await counted((req, res) => {
    if (req.url !== "/slow.json")
      res
        .writeHead(200, {
          "content-type": "application/json",
          "cache-control": "public,max-age=60",
        })
        .end("missing status")
  })
  transport.upstream = origin.origin
  const server = await servePreviewFiles({
    deployment: new URL("https://fixture.vercel.app/"),
    share: true,
  })
  release.push(server.close)
  transport.omitStatus = true
  expect((await fetch(server.origin + "/data.json")).status).toBe(502)
  transport.omitStatus = false
  transport.onSocket.mockImplementationOnce((socket) => socket.setTimeout(30))
  expect((await fetch(server.origin + "/slow.json")).status).toBe(502)
  expect(server.traffic.get("/slow.json")?.failures).toBe(1)
  expect(server.traffic.get("/slow.json")?.failureReasons).toEqual({
    "upstream-timeout": 1,
  })
  expect(server.upstreamErrorSamples).toMatchObject([
    {
      kind: "other-static",
      method: "GET",
      code: "upstream-timeout",
      clientClosed: false,
    },
  ])
})

it("distinguishes a reused socket reset before headers and never retries or leaks the request", async () => {
  let attempts = 0
  const origin = await counted((_req, res) => {
    if (++attempts === 2) res.destroy()
    else res.end("ok")
  })
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  const target = server.origin + "/private?token=secret"
  expect(await (await fetch(target)).text()).toBe("ok")
  const reply = await fetch(target, {
    headers: { "sec-fetch-dest": "document" },
  })
  expect(reply.status).toBe(502)
  expect(attempts).toBe(2)
  expect(server.upstreamErrorSamples).toEqual([
    {
      kind: "pass-through",
      method: "GET",
      destination: "document",
      code: "ECONNRESET",
      reusedSocket: true,
      clientClosed: false,
      failedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
      elapsedMs: expect.any(Number),
    },
  ])
  expect(server.traffic.get("pass-through")?.failureReasons).toEqual({
    acquisition: 1,
  })
  expect(await (await fetch(target)).text()).toBe("ok")
  expect(attempts).toBe(3)
})

it("bounds the diagnostic sample without truncating the upstream or failure totals", async () => {
  const origin = await counted((_req, res) => res.destroy())
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  for (let i = 0; i < 65; i++) {
    const reply = await fetch(server.origin + "/private", { method: "POST" })
    expect(reply.status).toBe(502)
  }
  expect(server.upstreamErrorSamples).toHaveLength(64)
  expect(server.traffic.get("pass-through")).toMatchObject({
    requests: 65,
    upstream: 65,
    failures: 65,
    failureReasons: { acquisition: 65 },
  })
})

it("terminates a pass-through client stream interrupted after its first bytes", async () => {
  const received = Promise.withResolvers<void>()
  const origin = await counted((_req, res) => {
    res.writeHead(200, {
      "content-type": "text/plain",
      "content-length": "100",
    })
    res.write("initial")
    void received.promise.then(() => res.destroy())
  })
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  const result = await fetch(server.origin + "/document")
  const reader = result.body!.getReader()
  expect(new TextDecoder().decode((await reader.read()).value)).toBe("initial")
  received.resolve()
  await expect(reader.read()).rejects.toThrow()
  await expect.poll(() => server.traffic.get("pass-through")?.failures).toBe(1)
  expect(server.traffic.get("pass-through")?.failureReasons).toEqual({
    "upstream-read": 1,
  })
  expect(server.upstreamErrorSamples).toEqual([])
})

it("names the explicit opt-out when an otherwise reusable file is fetched twice", async () => {
  let reads = 0
  const origin = await counted((_req, res) => {
    res
      .writeHead(200, {
        "content-type": "application/json",
        "cache-control": "public,max-age=60",
      })
      .end(String(++reads))
  })
  const server = await servePreviewFiles({ deployment: origin, share: false })
  release.push(server.close)
  for (const value of [1, 2]) {
    const response = await fetch(server.origin + "/catalog.json")
    expect(await response.json()).toBe(value)
  }
  expect(server.traffic.get("/catalog.json")).toMatchObject({
    requests: 2,
    upstreamGets: 2,
    reused: 0,
    decisions: { "sharing-disabled": 2 },
  })
})

it("forwards a chunked upload on a static target and records the transfer bypass first", async () => {
  const origin = await counted((req, res) => req.pipe(res))
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  const response = await new Promise<IncomingMessage>((resolve, reject) => {
    const upload = httpRequest(
      server.origin + "/catalog.json",
      { method: "POST" },
      resolve,
    )
    upload.on("error", reject)
    upload.write("first")
    upload.end("last")
  })
  expect(await text(response)).toBe("firstlast")
  expect(server.traffic.get("/catalog.json")?.decisions).toEqual({
    "transfer-encoding": 1,
  })
})

it("cancels the upstream upload when its client interrupts the body", async () => {
  const started = Promise.withResolvers<void>(),
    aborted = Promise.withResolvers<void>()
  const origin = await counted((req) => {
    req.on("data", () => started.resolve())
    req.on("aborted", () => aborted.resolve())
  })
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  const write = httpRequest(server.origin + "/upload", { method: "POST" })
  const closed = once(write, "error")
  write.write("first")
  await started.promise
  write.destroy()
  await Promise.all([closed, aborted.promise])
  await expect.poll(() => server.traffic.get("pass-through")?.failures).toBe(1)
  expect(server.traffic.get("pass-through")).toMatchObject({
    decisions: { "pass-through": 1 },
    failureReasons: { "client-upload": 1 },
  })
  expect(server.upstreamErrorSamples).toEqual([])
})

it("keeps identity errors private and lets the next request recover", async () => {
  const secret = "private-fixture-marker"
  const local = await counted((_req, response) =>
    response
      .writeHead(200, {
        "content-type": "application/octet-stream",
        "cache-control": "public,max-age=60",
      })
      .end("complete"),
  )
  transport.upstream = local.origin
  const server = await servePreviewFiles({
    deployment: new URL("https://fixture.vercel.app/"),
    share: true,
    identity: vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new Error(secret))
      .mockResolvedValue(secret),
  })
  release.push(server.close)
  const url = server.origin + "/art.pack"
  const first = await fetch(url)
  expect(first.status).toBe(502)
  expect(await first.text()).toBe("")
  expect(await (await fetch(url)).text()).toBe("complete")
  expect(await (await fetch(url)).text()).toBe("complete")
  const counts = server.traffic.get("/art.pack")
  expect(counts).toEqual({
    kind: "pack",
    requests: 3,
    upstream: 1,
    upstreamGets: 1,
    reused: 1,
    failures: 1,
    decisions: { "acquisition-failed": 1, stored: 1, hit: 1 },
    failureReasons: { identity: 1 },
  })
  expect(JSON.stringify(counts)).not.toContain(secret)
})

it("attributes a browser that closes a live response before its end", async () => {
  const origin = await counted((_req, response) => {
    response.writeHead(200, { "content-type": "text/plain" })
    response.write("initial")
  })
  const server = await servePreviewFiles({ deployment: origin, share: true })
  release.push(server.close)
  const reply = await fetch(server.origin + "/document")
  const reader = reply.body!.getReader()
  expect((await reader.read()).done).toBe(false)
  await reader.cancel()
  await expect
    .poll(() => server.traffic.get("pass-through")?.failureReasons)
    .toEqual({ "client-closed": 1 })
})

it("identifies a request interrupted by closing the runner", async () => {
  const started = Promise.withResolvers<void>()
  const origin = await counted(() => started.resolve())
  const server = await servePreviewFiles({ deployment: origin, share: true })
  const pending = fetch(server.origin + "/file.json").catch(() => undefined)
  try {
    await started.promise
  } finally {
    await server.close()
  }
  await pending
  expect(server.traffic.get("/file.json")?.failureReasons).toEqual({
    "during-shutdown": 1,
  })
  expect(server.upstreamErrorSamples).toEqual([])
})

it("propagates a bind failure before a deployment is made available", async () => {
  vi.spyOn(Server.prototype, "listen").mockImplementationOnce(() => {
    throw new Error("test listener unavailable")
  })
  await expect(
    servePreviewFiles({
      deployment: new URL("http://127.0.0.1:1234/"),
      share: true,
    }),
  ).rejects.toThrow("test listener unavailable")
})

it("closes the listener if startup cannot determine a usable address", async () => {
  const closed = vi.fn()
  vi.spyOn(Server.prototype, "address").mockImplementationOnce(function (
    this: Server,
  ) {
    this.once("close", closed)
    release.push(async () => {
      if (this.listening) await stop(this)
    })
    return null
  })
  await expect(
    servePreviewFiles({
      deployment: new URL("http://127.0.0.1:1234/"),
      share: true,
    }),
  ).rejects.toThrow("Missing Preview listener address")
  await expect.poll(() => closed.mock.calls.length).toBe(1)
})

it("rejects an incomplete incoming request before opening an upstream connection", async () => {
  const upstream = await counted((_req, res) => res.end("unexpected request"))
  const address = Server.prototype.address
  vi.spyOn(Server.prototype, "address").mockImplementationOnce(function (
    this: Server,
  ) {
    this.prependListener("request", (req: IncomingMessage) => {
      if (req.headers["x-fixture-omit"] === "method") req.method = undefined
      else req.url = undefined
    })
    return address.call(this)
  })
  const relay = await servePreviewFiles({ deployment: upstream, share: true })
  release.push(relay.close)
  for (const field of ["method", "url"]) {
    const reply = await fetch(relay.origin + "/data.json", {
      headers: { "x-fixture-omit": field },
    })
    expect(reply.status).toBe(403)
  }
  expect(relay.traffic.size).toBe(0)
})
