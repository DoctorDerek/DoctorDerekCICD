import { ChildProcess, spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFile, mkdir, writeFile } from "node:fs/promises"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { previewIdentityFromEnvironment } from "@/scripts/playwright/previewIdentity"
import servePreviewFiles, {
  type FileTraffic,
} from "@/scripts/playwright/servePreviewFiles"

vi.mock("node:child_process", async (original) => ({
  ...(await original<typeof import("node:child_process")>()),
  spawn: vi.fn(),
}))
vi.mock("node:fs/promises", async (original) => ({
  ...(await original<typeof import("node:fs/promises")>()),
  appendFile: vi.fn(),
  mkdir: vi.fn(),
  writeFile: vi.fn(),
}))
vi.mock("@/scripts/playwright/servePreviewFiles", async (original) => ({
  ...(await original<
    typeof import("@/scripts/playwright/servePreviewFiles")
  >()),
  default: vi.fn(),
}))
vi.mock("@/scripts/playwright/previewIdentity", () => ({
  previewIdentityFromEnvironment: vi.fn(),
}))

const { default: runSharedPreview } = await vi.importActual<
  typeof import("@/scripts/playwright/runSharedPreview")
>("@/scripts/playwright/runSharedPreview.ts")
const close = vi.fn(async () => undefined)
const counts = {
  requests: 3,
  upstream: 1,
  upstreamGets: 1,
  reused: 2,
  failures: 0,
}
const source = {
  origin: "http://127.0.0.1:4312",
  upstreamErrorSamples: [],
  close,
  traffic: new Map([
    [
      "/art.pack?fixture=1",
      {
        kind: "pack" as const,
        ...counts,
        decisions: { stored: 1, joined: 1, hit: 1 },
        failureReasons: {},
      },
    ],
  ]),
}
function children(onRun: (child: ChildProcess, index: number) => void) {
  let index = 0
  vi.mocked(spawn).mockImplementation(() => {
    const child = new ChildProcess()
    const phase = index++
    queueMicrotask(() => onRun(child, phase))
    return child
  })
}
beforeEach(() => {
  vi.stubEnv("PLAYWRIGHT_TEST_BASE_URL", "https://fixture.vercel.app")
  vi.stubEnv("PLAYWRIGHT_DIRECT_SMOKE_GREP", "deployment health")
  vi.stubEnv("PLAYWRIGHT_SUITE_TIMEOUT_MS", "9000")
  vi.stubEnv("PLAYWRIGHT_VERCEL_TRUSTED_OIDC", "false")
  vi.stubEnv("PLAYWRIGHT_HTML_OUTPUT_DIR", "")
  vi.stubEnv("GITHUB_STEP_SUMMARY", "")
  vi.stubEnv("GITHUB_OUTPUT", "")
  vi.stubEnv("PLAYWRIGHT_PREVIEW_REVISION", "fixture-head")
  vi.mocked(servePreviewFiles).mockResolvedValue(source)
  children((child) => child.emit("close", 0))
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

it.each([
  ["PLAYWRIGHT_TEST_BASE_URL", undefined, /Invalid URL/],
  ["PLAYWRIGHT_TEST_BASE_URL", "https://fixture.invalid", /Preview origin/],
  ["PLAYWRIGHT_DIRECT_SMOKE_GREP", undefined, /smoke selection/],
  ["PLAYWRIGHT_DIRECT_SMOKE_GREP", "  ", /smoke selection/],
  ["PLAYWRIGHT_SUITE_TIMEOUT_MS", "0", /time budget/],
  ["PLAYWRIGHT_SUITE_TIMEOUT_MS", "unknown", /time budget/],
] as const)(
  "rejects unusable workflow input %s=%s before spawning a client",
  async (key, value, message) => {
    vi.stubEnv(key, value)
    await expect(runSharedPreview([])).rejects.toThrow(message)
    expect(spawn).not.toHaveBeenCalled()
  },
)

it("cleans up an interrupted full suite and still writes its traffic report", async () => {
  const previous = process.listeners("SIGTERM")
  const kills: string[] = []
  children((child, phase) => {
    if (phase === 1) {
      vi.spyOn(child, "kill").mockImplementation((signal) => {
        kills.push(String(signal))
        return true
      })
      const listener = process
        .listeners("SIGTERM")
        .find((entry) => !previous.includes(entry))
      if (!listener) throw new Error("Missing child termination listener")
      listener("SIGTERM")
      child.emit("close", 130)
    } else child.emit("close", 0)
  })
  await expect(runSharedPreview([])).rejects.toThrow(
    "Playwright was interrupted",
  )
  expect(kills).toEqual(["SIGTERM"])
  expect(process.listeners("SIGTERM")).toEqual(previous)
  expect(close).toHaveBeenCalledOnce()
  expect(mkdir).toHaveBeenCalledWith("playwright-report", { recursive: true })
  const report = JSON.parse(String(vi.mocked(writeFile).mock.calls[0][1]))
  expect(report).toMatchObject({
    totals: counts,
    files: [
      {
        ...counts,
        decisions: { stored: 1, joined: 1, hit: 1 },
        fileId: createHash("sha256")
          .update("/art.pack?fixture=1")
          .digest("hex"),
      },
    ],
    directExit: 0,
    broadExit: 1,
  })
  expect(appendFile).not.toHaveBeenCalled()
})

it("ends the job when the smoke subprocess is terminated before the full suite", async () => {
  children((child) => child.emit("close", null, "SIGTERM"))
  await expect(runSharedPreview([])).rejects.toThrow(
    "Playwright was interrupted",
  )
  expect(spawn).toHaveBeenCalledTimes(1)
  expect(servePreviewFiles).not.toHaveBeenCalled()
})

it("records the direct and full-suite results and the shared traffic in the requested summary", async () => {
  vi.stubEnv("GITHUB_STEP_SUMMARY", "summary.md")
  vi.stubEnv("PLAYWRIGHT_HTML_OUTPUT_DIR", "custom-report")
  expect(
    await runSharedPreview(["--workers=2", "--global-timeout=100000"]),
  ).toBe(0)
  expect(mkdir).toHaveBeenCalledWith("custom-report", { recursive: true })
  expect(appendFile).toHaveBeenCalledWith(
    "summary.md",
    expect.stringContaining("| 3 | 1 | 1 | 2 | 0 | 0 |"),
  )
  expect(appendFile).toHaveBeenCalledWith(
    "summary.md",
    expect.stringContaining("| pack | hit × 1, joined × 1, stored × 1 | — |"),
  )
  for (const output of [writeFile, appendFile])
    expect(String(vi.mocked(output).mock.calls[0][1])).not.toContain(
      "fixture=1",
    )
  expect(vi.mocked(spawn).mock.calls[1]?.[1]).toContain("--workers=2")
})

it("keeps sampled error codes and socket state in the JSON report only", async () => {
  vi.stubEnv("GITHUB_STEP_SUMMARY", "summary.md")
  vi.stubEnv("GITHUB_OUTPUT", "step-output")
  const sample = {
    kind: "pass-through",
    method: "GET",
    destination: "document",
    failedAt: "2026-12-08T00:00:01.000Z",
    elapsedMs: 456,
    code: "ECONNRESET",
    clientClosed: false,
    reusedSocket: true,
  } as const
  vi.mocked(servePreviewFiles).mockResolvedValueOnce({
    ...source,
    upstreamErrorSamples: [sample],
    traffic: new Map([
      [
        "pass-through",
        {
          kind: sample.kind,
          requests: 1,
          upstream: 1,
          upstreamGets: 1,
          failures: 1,
          reused: 0,
          decisions: { "pass-through": 1 },
          failureReasons: { acquisition: 1 },
        },
      ],
    ]),
  })
  expect(await runSharedPreview([])).toBe(0)
  const json = JSON.parse(String(vi.mocked(writeFile).mock.calls[0][1]))
  expect(json.upstreamErrorSamples).toEqual([sample])
  expect(appendFile).toHaveBeenCalledTimes(2)
  for (const [, output] of vi.mocked(appendFile).mock.calls)
    expect(String(output)).not.toMatch(
      /ECONNRESET|reusedSocket|failedAt|elapsedMs/,
    )
})

it("groups failures by file class without exposing paths or signed queries", async () => {
  vi.stubEnv("GITHUB_STEP_SUMMARY", "summary.md")
  vi.stubEnv("GITHUB_OUTPUT", "step-output")
  const traffic = new Map<string, FileTraffic>()
  for (const name of ["one", "two"]) {
    traffic.set("/private/" + name + ".pack?signature=fixture-secret", {
      kind: "pack",
      requests: 2,
      upstream: 2,
      upstreamGets: 2,
      reused: 0,
      failures: 1,
      decisions: { "zero-freshness": 2 },
      failureReasons: { "client-closed": 1 },
    })
  }
  traffic.set("/private/session", {
    kind: "pass-through",
    requests: 1,
    upstream: 0,
    upstreamGets: 0,
    reused: 0,
    failures: 1,
    decisions: { "pass-through": 1 },
    failureReasons: { identity: 1 },
  })
  vi.mocked(servePreviewFiles).mockResolvedValueOnce({ ...source, traffic })
  expect(await runSharedPreview([])).toBe(0)
  const summary = String(vi.mocked(appendFile).mock.calls[0][1])
  const json = String(vi.mocked(writeFile).mock.calls[0][1])
  expect(summary).toContain("| Delivery errors | Early client closures |")
  expect(summary).toContain("| 5 | 4 | 4 | 0 | 1 | 2 |")
  expect(summary).toContain("| pack | zero-freshness × 4 | client-closed × 2 |")
  expect(summary).toContain(
    "| pass-through | pass-through × 1 | identity × 1 |",
  )
  expect(summary + json).not.toMatch(/private|signature|fixture-secret/)
  const [target, output] = vi.mocked(appendFile).mock.calls[1]
  expect(target).toBe("step-output")
  const line = String(output)
  expect(line).toMatch(/^preview_traffic=.+\n$/)
  expect(line).not.toMatch(/private|signature|fixture-secret|fileId/)
  const publication: unknown = JSON.parse(line.slice("preview_traffic=".length))
  expect(publication).toEqual({
    revision: "fixture-head",
    deployment: "fixture.vercel.app",
    overview: expect.stringContaining("| 5 | 0 | 4 | 0.0% |"),
    details: expect.stringContaining(
      "| pack | zero-freshness × 4 | client-closed × 2 |",
    ),
  })
  expect(line).toContain("All 4 requests for 2 packs went upstream")
  expect(line).toContain("1 delivery error.")
  expect(line).toContain("2 client connections closed early.")
  expect(line).not.toContain("3 delivery failures")
  expect(JSON.parse(json)).toMatchObject({
    totals: { requests: 5, upstream: 4, failures: 3 },
    files: [
      { failureReasons: { "client-closed": 1 } },
      { failureReasons: { "client-closed": 1 } },
      { failureReasons: { identity: 1 } },
    ],
  })
})

it.each([0, 1])(
  "preserves suite exit %i if comment output fails",
  async (exit) => {
    vi.stubEnv("GITHUB_OUTPUT", "unwritable")
    children((child, phase) => child.emit("close", phase === 1 ? exit : 0))
    vi.mocked(appendFile).mockRejectedValueOnce(new Error("private path"))
    const warning = vi
      .spyOn(process, "emitWarning")
      .mockImplementation(() => {})
    expect(await runSharedPreview([])).toBe(exit)
    expect(warning).toHaveBeenCalledWith(
      "Playwright PR traffic summary unavailable",
    )
    expect(writeFile).toHaveBeenCalledOnce()
  },
)

it("shares a pending credential renewal across concurrent acquisitions and permits a later retry", async () => {
  vi.stubEnv("PLAYWRIGHT_VERCEL_TRUSTED_OIDC", "true")
  const resolveIdentity = vi
    .fn()
    .mockResolvedValueOnce({ token: "first" })
    .mockRejectedValueOnce(new Error("temporary identity error"))
    .mockResolvedValueOnce({ token: "next" })
  vi.mocked(previewIdentityFromEnvironment).mockReturnValue(resolveIdentity)
  vi.mocked(servePreviewFiles).mockImplementation(async ({ identity }) => {
    if (!identity) throw new Error("Expected the parent identity")
    expect(await Promise.all([identity(), identity()])).toEqual([
      "first",
      "first",
    ])
    await expect(identity()).rejects.toThrow("temporary identity error")
    expect(await identity()).toBe("next")
    return source
  })
  expect(await runSharedPreview([])).toBe(0)
  expect(resolveIdentity).toHaveBeenCalledTimes(3)
})

it.each(["direct", "server startup"] as const)(
  "enforces the single deadline after %s",
  async (stage) => {
    let now = 0
    vi.spyOn(Date, "now").mockImplementation(() => now)
    children((child) => {
      if (stage === "direct") now = 9000
      child.emit("close", 0)
    })
    vi.mocked(servePreviewFiles).mockImplementation(async () => {
      now = 9000
      return source
    })
    await expect(runSharedPreview([])).rejects.toThrow(
      stage === "direct" ? /Direct Preview exhausted/ : /No time left/,
    )
    expect(spawn).toHaveBeenCalledTimes(1)
    expect(close).toHaveBeenCalledTimes(stage === "direct" ? 0 : 1)
  },
)
