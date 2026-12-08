import type { FileTraffic } from "./servePreviewFiles"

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
    "| File class | Cache decisions | Delivery failures |",
    "| --- | --- | --- |",
    ...rows.sort(),
    "",
    "Each request has one decision. A failed delivery also appears in the last column.",
    "",
    "",
  ].join("\n")
}
