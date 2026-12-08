import type { FileTraffic } from "./servePreviewFiles"
import { previewDeliveryCounts } from "./previewTrafficSummary"

type TrafficTotals = Pick<FileTraffic, "requests" | "reused" | "upstream">

export default function previewTrafficComment(
  { requests, reused, upstream }: TrafficTotals,
  files: readonly FileTraffic[],
) {
  if (!requests) return "No broad-suite requests recorded."
  const count = (value: number) => value.toLocaleString("en-US")
  const rate = ((100 * reused) / requests).toFixed(1)
  const rows = [
    "| Runner requests | Reused | Upstream attempts | Reuse rate |",
    "| ---: | ---: | ---: | ---: |",
    `| ${count(requests)} | ${count(reused)} | ${count(upstream)} | ${rate}% |`,
  ]
  const repeated = files.filter(
    (file) =>
      file.kind === "pack" &&
      file.requests > 1 &&
      file.upstreamGets === file.requests,
  )
  if (repeated.length) {
    const gets = repeated.reduce((sum, file) => sum + file.upstreamGets, 0)
    const targets =
      repeated.length === 1 ? "one pack" : `${count(repeated.length)} packs`
    rows.push(
      "",
      `⚠️ All ${count(gets)} requests for ${targets} went upstream.`,
    )
  }
  const { closed, errors, acquisition, timeouts } = previewDeliveryCounts(files)
  if (errors) {
    const other = errors - acquisition - timeouts
    const breakdown = [
      acquisition &&
        `${count(acquisition)} acquisition error${acquisition === 1 ? "" : "s"}`,
      timeouts &&
        `${count(timeouts)} upstream timeout${timeouts === 1 ? "" : "s"}`,
      other && `${count(other)} other`,
    ].filter(Boolean)
    const label = other ? "delivery" : "transport"
    const total = `${count(errors)} ${label} error${errors === 1 ? "" : "s"}`
    const message =
      breakdown.length > 1
        ? total + " — " + breakdown.join(", ")
        : other
          ? total
          : breakdown[0]
    rows.push("", `⚠️ ${message}.`)
  }
  if (closed)
    rows.push(
      "",
      `ℹ️ ${count(closed)} client connection${closed === 1 ? "" : "s"} closed early.`,
    )
  return rows.join("\n")
}
