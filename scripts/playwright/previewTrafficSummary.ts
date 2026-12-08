import type { FileTraffic } from "./servePreviewFiles"

export function previewDeliveryCounts(files: readonly FileTraffic[]) {
  let closed = 0
  let errors = 0
  let acquisition = 0
  let timeouts = 0
  for (const { failures, failureReasons } of files) {
    const early = failureReasons["client-closed"] ?? 0
    closed += early
    errors += failures - early
    acquisition += failureReasons.acquisition ?? 0
    timeouts += failureReasons["upstream-timeout"] ?? 0
  }
  return { closed, errors, acquisition, timeouts }
}

function describeCounts(
  files: readonly FileTraffic[],
  field: "decisions" | "failureReasons",
) {
  const totals = new Map<string, number>()
  for (const file of files)
    for (const [reason, count] of Object.entries(file[field]))
      totals.set(reason, (totals.get(reason) ?? 0) + count)
  return (
    Array.from(totals, ([reason, count]) => reason + " × " + count)
      .sort()
      .join(", ") || "—"
  )
}

export default function previewTrafficSummary(files: readonly FileTraffic[]) {
  if (!files.length) return ""
  const groups = Map.groupBy(files, (file) => file.kind)
  const rows = Array.from(groups, ([kind, group]) => {
    const decisions = describeCounts(group, "decisions")
    const failures = describeCounts(group, "failureReasons")
    return `| ${kind} | ${decisions} | ${failures} |`
  })
  return [
    "| File class | Cache decisions | Delivery interruptions |",
    "| --- | --- | --- |",
    ...rows.sort(),
    "",
    "Each request has one decision. The last column counts early closures and errors separately from test results.",
    "",
    "",
  ].join("\n")
}
