import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { appendFile, mkdir, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { join, resolve } from "node:path"
import { previewIdentityFromEnvironment } from "./previewIdentity"
import previewTrafficComment from "./previewTrafficComment"
import previewTrafficSummary, {
  previewDeliveryCounts,
} from "./previewTrafficSummary"
import { isVercelPreview } from "./previewTarget"
import servePreviewFiles, { PREVIEW_READ_TIMEOUT_MS } from "./servePreviewFiles"

function runPlaywright(args: string[], env: NodeJS.ProcessEnv) {
  const cli = createRequire(resolve("package.json")).resolve(
    "@playwright/test/cli",
  )
  return new Promise<number>((done, reject) => {
    const child = spawn(process.execPath, [cli, "test", ...args], {
      env,
      stdio: "inherit",
    })
    let interrupted = false
    const stop = () => {
      interrupted = true
      child.kill("SIGTERM")
    }
    process.once("SIGINT", stop)
    process.once("SIGTERM", stop)
    child.once("error", reject)
    child.once("close", (code) => {
      process.off("SIGINT", stop)
      process.off("SIGTERM", stop)
      if (interrupted || code === null)
        reject(new Error("Playwright was interrupted"))
      else done(code)
    })
  })
}

export default async function runSharedPreview(args: string[]) {
  const origin = new URL(process.env.PLAYWRIGHT_TEST_BASE_URL ?? "")
  if (!isVercelPreview(origin))
    throw new Error("Expected the resolved HTTPS Vercel Preview origin")
  const smoke = process.env.PLAYWRIGHT_DIRECT_SMOKE_GREP
  const budget = Number(process.env.PLAYWRIGHT_SUITE_TIMEOUT_MS)
  if (!smoke?.trim() || !Number.isSafeInteger(budget) || budget <= 0)
    throw new Error(
      "Shared Preview requires a direct smoke selection and a suite time budget",
    )
  const deadline = Date.now() + budget
  const identity =
    process.env.PLAYWRIGHT_VERCEL_TRUSTED_OIDC === "true"
      ? previewIdentityFromEnvironment()
      : null
  let renewal: Promise<string> | undefined
  const started = new Date().toISOString()
  const direct = await runPlaywright(
    [
      "--grep",
      smoke,
      "--reporter=line",
      "--trace=off",
      "--output=test-results-direct-preview",
      "--global-timeout=" + Math.min(budget, 300_000),
    ],
    process.env,
  )
  const broadStarted = new Date().toISOString()
  if (Date.now() >= deadline)
    throw new Error("Direct Preview exhausted the suite time budget")
  const source = await servePreviewFiles({
    deployment: origin,
    share: true,
    identity: identity
      ? () => {
          renewal ??= identity(PREVIEW_READ_TIMEOUT_MS)
            .then(({ token }) => token)
            .finally(() => {
              renewal = undefined
            })
          return renewal
        }
      : undefined,
  })
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PLAYWRIGHT_TEST_BASE_URL: source.origin,
    PLAYWRIGHT_PREVIEW_DEPLOYMENT_URL: origin.origin,
    PLAYWRIGHT_VERCEL_TRUSTED_OIDC: "false",
  }
  delete env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  delete env.ACTIONS_ID_TOKEN_REQUEST_URL
  let broad = 1
  try {
    const remaining = deadline - Date.now()
    if (remaining <= 0)
      throw new Error("No time left for the full Playwright suite")
    broad = await runPlaywright(
      [
        ...args.filter((a) => !a.startsWith("--global-timeout=")),
        "--global-timeout=" + remaining,
      ],
      env,
    )
  } finally {
    await source.close()
    const files = Array.from(source.traffic, ([key, counts]) => ({
      fileId: createHash("sha256").update(key).digest("hex"),
      ...counts,
    }))
    const totals = files.reduce(
      (sum, file) => ({
        requests: sum.requests + file.requests,
        upstream: sum.upstream + file.upstream,
        upstreamGets: sum.upstreamGets + file.upstreamGets,
        reused: sum.reused + file.reused,
        failures: sum.failures + file.failures,
      }),
      { requests: 0, upstream: 0, upstreamGets: 0, reused: 0, failures: 0 },
    )
    const finished = new Date().toISOString()
    const report = {
      deployment: origin.hostname,
      revision: process.env.PLAYWRIGHT_PREVIEW_REVISION,
      started,
      broadStarted,
      finished,
      directExit: direct,
      broadExit: broad,
      totals,
      files,
      upstreamErrorSamples: source.upstreamErrorSamples,
    }
    const folder = process.env.PLAYWRIGHT_HTML_OUTPUT_DIR || "playwright-report"
    await mkdir(folder, { recursive: true })
    await writeFile(
      join(folder, "shared-preview-traffic.json"),
      JSON.stringify(report, null, 2) + "\n",
    )
    const breakdown = previewTrafficSummary(files)
    if (process.env.GITHUB_STEP_SUMMARY) {
      const { errors, closed } = previewDeliveryCounts(files)
      await appendFile(
        process.env.GITHUB_STEP_SUMMARY,
        "\n### Shared Preview file delivery\n\n" +
          "| Broad suite requests to runner | Upstream attempts | Upstream GETs | Reused responses | Delivery errors | Early client closures |\n" +
          "| ---: | ---: | ---: | ---: | ---: | ---: |\n" +
          `| ${totals.requests} | ${totals.upstream} | ${totals.upstreamGets} | ${totals.reused} | ${errors} | ${closed} |\n\n` +
          breakdown +
          `Direct Preview started at ${started}. The broad suite ran from ${broadStarted} to ${finished}. Compare both windows with the deployed host’s edge events.\n`,
      )
    }
    if (process.env.GITHUB_OUTPUT && report.revision) {
      const traffic = {
        revision: report.revision,
        deployment: report.deployment,
        overview: previewTrafficComment(totals, files),
        details: breakdown.trimEnd(),
      }
      try {
        await appendFile(
          process.env.GITHUB_OUTPUT,
          `preview_traffic=${JSON.stringify(traffic)}\n`,
        )
      } catch {
        process.emitWarning("Playwright PR traffic summary unavailable")
      }
    }
  }
  return direct || broad
}
