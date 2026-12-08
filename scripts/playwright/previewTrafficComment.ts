import type { FileTraffic } from "./servePreviewFiles"

type TrafficTotals = Pick<
  FileTraffic,
  "requests" | "reused" | "upstream" | "failures"
>

export default function previewTrafficComment(
  { requests, reused, upstream, failures }: TrafficTotals,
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
  if (failures)
    rows.push(
      "",
      `⚠️ ${count(failures)} delivery failure${failures === 1 ? "" : "s"} recorded.`,
    )
  return rows.join("\n")
}
