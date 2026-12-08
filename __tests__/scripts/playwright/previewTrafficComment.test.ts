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
    { requests: 20_875, reused: 13_893, upstream: 6_982, failures: 12 },
    [pack(901, 901), pack(1, 1), pack(10, 1)],
  )
  expect(overview).toContain("| 20,875 | 13,893 | 6,982 | 66.6% |")
  expect(overview).toContain("All 901 requests for one pack went upstream.")
  expect(overview).toContain("12 delivery failures recorded.")
})

it("keeps distinct cold packs, partial reuse and other resources out of the notice", () => {
  const overview = previewTrafficComment(
    { requests: 7, reused: 2, upstream: 5, failures: 0 },
    [pack(1, 1), pack(1, 1), pack(3, 1), { ...pack(2, 2), kind: "image" }],
  )
  expect(overview).toContain("| 7 | 2 | 5 | 28.6% |")
  expect(overview).not.toContain("⚠")
})

it("reports an interrupted delivery independently of a successful cache read", () => {
  const file = { ...pack(2, 1), failures: 1 }
  expect(previewTrafficComment(file, [file])).toContain(
    "1 delivery failure recorded.",
  )
})
