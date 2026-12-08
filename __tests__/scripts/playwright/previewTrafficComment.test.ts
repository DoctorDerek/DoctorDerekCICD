import { expect, it } from "vitest"
import previewTrafficComment from "@/scripts/playwright/previewTrafficComment"
import type { FileTraffic } from "@/scripts/playwright/servePreviewFiles"

function pack(requests: number, upstreamGets: number): FileTraffic {
  return {
    kind: "pack",
    requests,
    upstreamGets,
    upstream: upstreamGets,
    reused: requests - upstreamGets,
    failures: 0,
    decisions: {},
    failureReasons: {},
  }
}

it("shows broad totals and singles out repeated upstream reads for the same pack", () => {
  const overview = previewTrafficComment(
    { requests: 20_875, reused: 13_893, upstream: 6_982 },
    [pack(901, 901), pack(1, 1), pack(10, 1)],
  )
  expect(overview).toContain("| 20,875 | 13,893 | 6,982 | 66.6% |")
  expect(overview).toContain("All 901 requests for one pack went upstream.")
  expect(overview).not.toContain("delivery error")
})

it("keeps distinct cold packs, partial reuse and other resources out of the notice", () => {
  const overview = previewTrafficComment(
    { requests: 7, reused: 2, upstream: 5 },
    [pack(1, 1), pack(1, 1), pack(3, 1), { ...pack(2, 2), kind: "image" }],
  )
  expect(overview).toContain("| 7 | 2 | 5 | 28.6% |")
  expect(overview).not.toMatch(/⚠|ℹ/)
})

it("reports the Values mix without counting early closures as transport errors", () => {
  const files: FileTraffic[] = [
    {
      ...pack(4_183, 4_183),
      kind: "pass-through",
      upstreamGets: 2_212,
      failures: 47,
      failureReasons: {
        acquisition: 30,
        "upstream-timeout": 4,
        "client-closed": 13,
      },
    },
    { ...pack(907, 10), failures: 2, failureReasons: { "client-closed": 2 } },
    { ...pack(932, 30), kind: "css" },
    {
      ...pack(13_036, 406),
      kind: "javascript",
      failures: 1,
      failureReasons: { "client-closed": 1 },
    },
    {
      ...pack(1_633, 343),
      kind: "image",
      failures: 2,
      failureReasons: { "client-closed": 2 },
    },
    {
      ...pack(246, 246),
      kind: "other-static",
      failures: 1,
      failureReasons: { "client-closed": 1 },
    },
  ]
  const overview = previewTrafficComment(
    { requests: 20_937, reused: 15_719, upstream: 5_218 },
    files,
  )
  expect(overview).toContain("| 20,937 | 15,719 | 5,218 | 75.1% |")
  expect(overview).toContain(
    "⚠️ 34 transport errors — 30 acquisition errors, 4 upstream timeouts.",
  )
  expect(overview).toContain("ℹ️ 19 client connections closed early.")
  expect(overview).not.toMatch(/53 delivery|failed tests/)
})

it("keeps a closure after a cache hit informational", () => {
  const file = {
    ...pack(2, 1),
    failures: 1,
    failureReasons: { "client-closed": 1 },
  }
  const overview = previewTrafficComment(file, [file])
  expect(overview).toContain("ℹ️ 1 client connection closed early.")
  expect(overview).not.toContain("⚠")
})

it.each([
  [{ "upstream-timeout": 1 }, "1 upstream timeout."],
  [{ acquisition: 1 }, "1 acquisition error."],
  [{ "cache-write": 1 }, "1 delivery error."],
  [{ "during-shutdown": 1 }, "1 delivery error."],
  [
    { identity: 1, "upstream-timeout": 2 },
    "3 delivery errors — 2 upstream timeouts, 1 other.",
  ],
] as const)("keeps non-closure errors visible %#", (failureReasons, notice) => {
  const failures = Object.values(failureReasons).reduce<number>(
    (sum, n) => sum + n,
    0,
  )
  const file = { ...pack(4, 1), failures, failureReasons }
  const overview = previewTrafficComment(file, [file])
  expect(overview).toContain("⚠️ " + notice)
  expect(overview).not.toContain("ℹ")
})
