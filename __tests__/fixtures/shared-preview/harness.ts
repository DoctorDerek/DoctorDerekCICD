import { createServer } from "node:http"
import { expect, type FullConfig } from "@playwright/test"
import servePreviewFiles from "@/scripts/playwright/servePreviewFiles"
import { files } from "./files"
import { listen, stop } from "./loopback"

async function startPair(share: boolean) {
  const attempts = new Map<string, number>()
  const workers = new Set<string>()
  const upstream = createServer((req, res) => {
    const path = req.url ?? ""
    const asset = files.get(path)
    if (!asset) {
      res.writeHead(200, {
        "content-type": "text/html",
        "cache-control": "no-store",
      })
      res.end(
        '<!doctype html><link rel="icon" href="data:,"><body>Fixture</body>',
      )
      return
    }
    attempts.set(path, (attempts.get(path) ?? 0) + 1)
    void expect
      .poll(
        () =>
          (source.traffic.get(path)?.requests ?? 0) >= 2 &&
          (attempts.get(path) ?? 0) >= (share ? 1 : 2),
        { timeout: 15_000, intervals: [10, 25, 50] },
      )
      .toBe(true)
      .then(() => {
        res.writeHead(200, {
          "content-type": asset.mime,
          ...(path === "/loose.png"
            ? {
                "cache-control": "public, max-age=31536000, must-revalidate",
                vary: "Accept",
              }
            : { "cache-control": "public, max-age=3600" }),
          "content-length": Buffer.byteLength(asset.body),
        })
        res.end(asset.body)
      })
      .catch(() =>
        res.writeHead(504).end("Timed out waiting for both cold workers"),
      )
  })
  const url = await listen(upstream)
  const source = await servePreviewFiles({ deployment: url, share })
  const counts = () =>
    Object.fromEntries(
      Array.from(files.keys(), (name) => [
        name,
        {
          arrivals: source.traffic.get(name)?.requests ?? 0,
          attempts: attempts.get(name) ?? 0,
          forwarded: source.traffic.get(name)?.upstreamGets ?? 0,
          decisions: { ...source.traffic.get(name)?.decisions },
          failures: source.traffic.get(name)?.failures,
        },
      ]),
    )
  let cold: ReturnType<typeof counts> | null = null
  return {
    origin: source.origin,
    complete(worker: string) {
      workers.add(worker)
      if (workers.size === 2 && !cold) cold = counts()
    },
    status: () => ({ workers: workers.size, cold, current: counts() }),
    async close() {
      await source.close()
      await stop(upstream)
    },
  }
}

export default async function startHarness(config: FullConfig) {
  const sites = new Map<string, Awaited<ReturnType<typeof startPair>>>()
  for (const project of config.projects) {
    for (const mode of ["shared", "bypass"])
      sites.set(
        "/" + project.name + "/" + mode,
        await startPair(mode === "shared"),
      )
  }
  const control = createServer((req, res) => {
    const parts = (req.url ?? "").split("/")
    const site = sites.get("/" + parts[1] + "/" + parts[2])
    if (!site) {
      res.writeHead(404).end()
      return
    }
    if (
      req.method === "POST" &&
      parts[3] === "done" &&
      /^\d+$/.test(parts[4] ?? "")
    )
      site.complete(parts[4])
    if (parts[3] === "origin") res.end(site.origin)
    else res.end(JSON.stringify(site.status()))
  })
  process.env.PLAYWRIGHT_SHARING_CONTROL = (await listen(control)).origin
  process.env.PLAYWRIGHT_PREVIEW_DEPLOYMENT_URL = "https://fixture.vercel.app"
  process.env.PLAYWRIGHT_VERCEL_TRUSTED_OIDC = "false"
  return async () => {
    await stop(control)
    await Promise.all(Array.from(sites.values(), (site) => site.close()))
  }
}
