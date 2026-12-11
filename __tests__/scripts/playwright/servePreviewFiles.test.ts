import { createServer, type RequestListener } from "node:http"
import { gzipSync } from "node:zlib"
import { afterEach, expect, it } from "vitest"
import { listen, stop } from "@/__tests__/fixtures/shared-preview/loopback"
import servePreviewFiles from "@/scripts/playwright/servePreviewFiles"

const close: Array<() => Promise<void>> = []
const publicJson = {
  "cache-control": "public, max-age=300",
  "content-type": "application/json",
}
async function fixture(handler: RequestListener) {
  const upstream = createServer(handler)
  const deployment = await listen(upstream)
  const relay = await servePreviewFiles({ deployment, share: true })
  close.push(async () => {
    await relay.close()
    await stop(upstream)
  })
  return relay
}
afterEach(async () => {
  await Promise.all(close.splice(0).map((stop) => stop()))
})

it.each([
  ["accept-language", "es", "en"],
  ["accept", "application/json", "application/ld+json"],
] as const)(
  "isolates deployment, query and %s variants on simultaneous first reads",
  async (vary, primary, other) => {
    const count = new Map<string, number>()
    const source = (revision: string) =>
      fixture((req, res) => {
        const variant = revision + " " + req.url + " " + req.headers[vary]
        count.set(variant, (count.get(variant) ?? 0) + 1)
        res
          .writeHead(200, {
            ...publicJson,
            "cache-control": "public, max-age=300, must-revalidate",
            vary,
          })
          .end(variant)
      })
    const first = await source("one"),
      second = await source("two")
    async function get(origin: string, query: string, variant: string) {
      return (
        await fetch(origin + "/data.json?" + query, {
          headers: { [vary]: variant },
        })
      ).text()
    }
    const values = await Promise.all([
      get(first.origin, "w=80", primary),
      get(first.origin, "w=80", other),
      get(first.origin, "w=80", primary),
      get(first.origin, "w=90", primary),
      get(second.origin, "w=80", primary),
    ])
    expect(values).toEqual([
      `one /data.json?w=80 ${primary}`,
      `one /data.json?w=80 ${other}`,
      `one /data.json?w=80 ${primary}`,
      `one /data.json?w=90 ${primary}`,
      `two /data.json?w=80 ${primary}`,
    ])
    expect([...count.values()]).toEqual([1, 1, 1, 1])
    expect(await get(first.origin, "w=80", other)).toBe(
      `one /data.json?w=80 ${other}`,
    )
    expect(first.traffic.get("/data.json?w=80")?.upstreamGets).toBe(2)
    expect(first.traffic.get("/data.json?w=80")?.decisions.stored).toBe(2)
    expect(first.traffic.get("/data.json?w=80")?.reused).toBe(2)
  },
)

it.each([
  [0, 3, { "zero-freshness": 2, "unshared-after-wait": 1 }],
  [31_536_000, 1, { stored: 1, joined: 1, hit: 1 }],
] as const)(
  "preserves must-revalidate on concurrent and later pack reads with max-age=%i",
  async (maxAge, expectedGets, decisions) => {
    const path = "/characters.pack"
    const cacheControl = `public, max-age=${maxAge}, must-revalidate`
    const release = Promise.withResolvers<void>()
    let calls = 0
    const relay = await fixture((_req, response) => {
      calls++
      void release.promise.then(() =>
        response
          .writeHead(200, {
            "content-type": "application/octet-stream",
            "cache-control": cacheControl,
            vary: "Accept",
            age: "128",
          })
          .end("pack"),
      )
    })
    async function get() {
      const response = await fetch(relay.origin + path, {
        headers: { accept: "application/octet-stream" },
      })
      expect(response.headers.get("cache-control")).toBe(cacheControl)
      expect(response.headers.get("vary")).toBe("Accept")
      expect(Number(response.headers.get("age"))).toBeGreaterThanOrEqual(128)
      return response.text()
    }
    const pending = Promise.all([get(), get()])
    try {
      await expect
        .poll(() => [relay.traffic.get(path)?.requests, calls])
        .toEqual([2, 1])
    } finally {
      release.resolve()
    }
    expect(await pending).toEqual(["pack", "pack"])
    expect(await get()).toBe("pack")
    expect(calls).toBe(expectedGets)
    expect(relay.traffic.get(path)).toMatchObject({
      requests: 3,
      upstreamGets: expectedGets,
      reused: 3 - expectedGets,
      failures: 0,
      decisions,
      failureReasons: {},
    })
  },
)

it.each([
  [
    "private",
    { "cache-control": "private, max-age=300, must-revalidate" },
    "no-shared-directive",
  ],
  [
    "no-store",
    { "cache-control": "public, no-store, max-age=300, must-revalidate" },
    "not-storable",
  ],
  [
    "revalidation",
    { "cache-control": "public, max-age=0, must-revalidate" },
    "zero-freshness",
  ],
  [
    "response no-cache",
    { "cache-control": "public, no-cache, max-age=300, must-revalidate" },
    "zero-freshness",
  ],
  ["expired at upstream", { age: "400" }, "expired"],
  ["set-cookie", { "set-cookie": "fixture=private" }, "set-cookie"],
  ["Vary star", { vary: "*" }, "unsafe-vary"],
  [
    "transport identity",
    { vary: "x-vercel-trusted-oidc-idp-token" },
    "unsafe-vary",
  ],
  [
    "HTML at an asset path",
    { "content-type": "text/html" },
    "unsupported-type",
  ],
] as const)(
  "fetches each %s response separately even on concurrent demand",
  async (_reason, headers, decision) => {
    let count = 0
    const relay = await fixture((_req, res) =>
      res.writeHead(200, { ...publicJson, ...headers }).end(String(++count)),
    )
    const responses = await Promise.all(
      Array.from({ length: 3 }, async () =>
        (await fetch(relay.origin + "/item.json")).text(),
      ),
    )
    expect(responses.sort()).toEqual(["1", "2", "3"])
    const counts = relay.traffic.get("/item.json")
    const assessed = counts?.decisions[decision] ?? 0
    expect(assessed).toBeGreaterThan(0)
    expect(assessed + (counts?.decisions["unshared-after-wait"] ?? 0)).toBe(3)
    expect(counts?.failures).toBe(0)
  },
)

it("passes through cookies, authorization, range, conditions, HEAD, writes and request revalidation", async () => {
  let count = 0
  const relay = await fixture((req, res) => {
    count++
    if (req.headers.range) {
      res
        .writeHead(206, { ...publicJson, "content-range": "bytes 0-1/4" })
        .end("ab")
      return
    }
    if (req.headers["if-none-match"]) {
      res.writeHead(304).end()
      return
    }
    if (req.method === "POST") {
      req.pipe(res)
      return
    }
    res
      .writeHead(200, publicJson)
      .end(req.headers.cookie ?? req.headers.authorization ?? String(count))
  })
  const path = relay.origin + "/data.json"
  expect(await (await fetch(path)).text()).toBe("1")
  expect(
    await (await fetch(path, { headers: { cookie: "profile=one" } })).text(),
  ).toBe("profile=one")
  expect(
    await (
      await fetch(path, { headers: { authorization: "Fixture two" } })
    ).text(),
  ).toBe("Fixture two")
  const range = await fetch(path, { headers: { range: "bytes=0-1" } })
  expect(range.status).toBe(206)
  expect(await range.text()).toBe("ab")
  expect(
    (await fetch(path, { headers: { "if-none-match": '"fixture"' } })).status,
  ).toBe(304)
  expect((await fetch(path, { method: "HEAD" })).status).toBe(200)
  expect(
    await (await fetch(path, { method: "POST", body: "test input" })).text(),
  ).toBe("test input")
  expect(
    await (
      await fetch(path, { headers: { "cache-control": "no-cache" } })
    ).text(),
  ).toBe("8")
  expect(await (await fetch(path)).text()).toBe("9")
  expect(count).toBe(9)
  expect(relay.traffic.get("/data.json")?.decisions).toEqual({
    stored: 2,
    cookie: 1,
    authorization: 1,
    range: 1,
    conditional: 1,
    method: 2,
    "request-cache-control": 1,
  })
})

it("distinguishes a reset before headers from an unusable redirect after acquisition", async () => {
  const relay = await fixture((req, res) => {
    if (req.url === "/reset.pack") res.destroy()
    else res.writeHead(302, { location: "http://[" }).end()
  })
  for (const path of ["/reset.pack", "/redirect.pack"]) {
    const reply = await fetch(relay.origin + path)
    expect(reply.status).toBe(502)
    expect(await reply.text()).toBe("")
  }
  expect(relay.traffic.get("/reset.pack")).toMatchObject({
    requests: 1,
    upstreamGets: 1,
    failures: 1,
    decisions: { "acquisition-failed": 1 },
    failureReasons: { acquisition: 1 },
  })
  expect(relay.traffic.get("/redirect.pack")).toMatchObject({
    requests: 1,
    upstreamGets: 1,
    failures: 1,
    decisions: { "response-status": 1 },
    failureReasons: { response: 1 },
  })
})

it("discards an interrupted file for every waiter and can recover with one successful GET", async () => {
  let count = 0
  const relay = await fixture((req, res) => {
    count++
    if (count === 1) {
      res.writeHead(200, { ...publicJson, "content-length": 32 })
      res.write("partial")
      void expect
        .poll(() => relay.traffic.get(req.url ?? "")?.requests, {
          interval: 10,
        })
        .toBe(2)
        .then(() => res.destroy())
        .catch(() => res.destroy())
    } else res.writeHead(200, publicJson).end("complete")
  })
  const path = relay.origin + "/data.json"
  const bad = await Promise.all([fetch(path), fetch(path)])
  expect(bad.map((r) => r.status)).toEqual([502, 502])
  const good = await Promise.all([fetch(path), fetch(path)])
  expect(await Promise.all(good.map((r) => r.text()))).toEqual([
    "complete",
    "complete",
  ])
  expect(count).toBe(2)
  expect(relay.traffic.get("/data.json")).toMatchObject({
    requests: 4,
    upstreamGets: 2,
    reused: 1,
    failures: 2,
    decisions: { "acquisition-failed": 2, stored: 1 },
    failureReasons: { "upstream-read": 2 },
  })
})

it("preserves encoded bytes and redirects without populating the static cache with a redirect", async () => {
  let redirects = 0
  const data = gzipSync("decoded fixture")
  const relay = await fixture((req, res) => {
    if (req.url === "/redirect.json") {
      redirects++
      res
        .writeHead(307, {
          ...publicJson,
          location: "http://" + req.headers.host + "/body.json",
        })
        .end()
      return
    }
    res
      .writeHead(200, {
        ...publicJson,
        "content-encoding": "gzip",
        "content-length": data.length,
      })
      .end(data)
  })
  for (let i = 0; i < 2; i++) {
    const redirect = await fetch(relay.origin + "/redirect.json", {
      redirect: "manual",
    })
    expect(redirect.status).toBe(307)
    expect(redirect.headers.get("location")).toBe("/body.json")
    const body = await fetch(relay.origin + "/body.json")
    expect(body.headers.get("content-encoding")).toBe("gzip")
    expect(await body.text()).toBe("decoded fixture")
  }
  expect(redirects).toBe(2)
  expect(relay.traffic.get("/redirect.json")?.decisions).toEqual({
    "response-status": 2,
  })
  expect(relay.traffic.get("/body.json")?.upstreamGets).toBe(1)
})

it("rejects a credential-bearing fixture or a non-Preview deployment before starting the listener", async () => {
  for (const deployment of [
    new URL("https://example.test"),
    new URL("http://127.0.0.1:1234"),
    new URL("https://approved.vercel.app/extra"),
  ]) {
    await expect(
      servePreviewFiles({
        deployment,
        share: true,
        identity: async () => "test-only",
      }),
    ).rejects.toThrow("Preview origin")
  }
})
