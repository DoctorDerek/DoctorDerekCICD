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

it("isolates deployment, query and negotiated bytes, including simultaneous first reads", async () => {
  const count = new Map<string, number>()
  const source = (revision: string) =>
    fixture((req, res) => {
      const variant =
        revision + " " + req.url + " " + req.headers["accept-language"]
      count.set(variant, (count.get(variant) ?? 0) + 1)
      res
        .writeHead(200, { ...publicJson, vary: "Accept-Language" })
        .end(variant)
    })
  const first = await source("one"),
    second = await source("two")
  async function get(origin: string, query: string, language: string) {
    return (
      await fetch(origin + "/data.json?" + query, {
        headers: { "accept-language": language },
      })
    ).text()
  }
  const values = await Promise.all([
    get(first.origin, "w=80", "es"),
    get(first.origin, "w=80", "en"),
    get(first.origin, "w=80", "es"),
    get(first.origin, "w=90", "es"),
    get(second.origin, "w=80", "es"),
  ])
  expect(values).toEqual([
    "one /data.json?w=80 es",
    "one /data.json?w=80 en",
    "one /data.json?w=80 es",
    "one /data.json?w=90 es",
    "two /data.json?w=80 es",
  ])
  expect([...count.values()]).toEqual([1, 1, 1, 1])
  expect(await get(first.origin, "w=80", "en")).toBe("one /data.json?w=80 en")
  expect(first.traffic.get("/data.json?w=80")?.upstreamGets).toBe(2)
})

it.each([
  ["private", { "cache-control": "private, max-age=300" }],
  ["no-store", { "cache-control": "public, no-store, max-age=300" }],
  ["revalidation", { "cache-control": "public, max-age=0, must-revalidate" }],
  ["expired at upstream", { age: "400" }],
  ["set-cookie", { "set-cookie": "fixture=private" }],
  ["Vary star", { vary: "*" }],
  ["transport identity", { vary: "x-vercel-trusted-oidc-idp-token" }],
  ["HTML at an asset path", { "content-type": "text/html" }],
] as const)(
  "fetches each %s response separately even on concurrent demand",
  async (_reason, headers) => {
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
