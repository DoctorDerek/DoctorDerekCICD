import { spawnSync } from "node:child_process"
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { afterEach, expect, it } from "vitest"

const scratch: string[] = []
afterEach(async () => {
  await Promise.all(
    scratch.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  )
})
it.each(["none", "direct", "broad"])(
  "runs the public package entry with a %s failure and preserves both phases",
  async (failure) => {
    const cwd = await mkdtemp(resolve("repomix-temp.preview-command-"))
    scratch.push(cwd)
    await copyFile(
      resolve("__tests__/fixtures/shared-preview/command.spec.ts"),
      join(cwd, "command.spec.ts"),
    )
    await writeFile(
      join(cwd, "playwright.config.mjs"),
      "export default {workers:1,retries:0,outputDir:process.cwd()+'/test-results',use:{baseURL:process.env.PLAYWRIGHT_TEST_BASE_URL}}",
    )
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "--eval",
        'import run from "doctorderek-cicd/shared-preview"; process.exitCode = await run(process.argv.slice(1))',
        "--",
        "--reporter=line,html",
        "--trace=off",
        "--global-timeout=60000",
      ],
      {
        cwd,
        encoding: "utf8",
        timeout: 85_000,
        env: {
          ...process.env,
          PLAYWRIGHT_TEST_BASE_URL: "https://fixture.vercel.app/",
          PLAYWRIGHT_VERCEL_TRUSTED_OIDC: "true",
          PLAYWRIGHT_DIRECT_SMOKE_GREP: "direct deployment smoke",
          PLAYWRIGHT_SUITE_TIMEOUT_MS: "60000",
          PLAYWRIGHT_HTML_OPEN: "never",
          PLAYWRIGHT_HTML_OUTPUT_DIR: join(cwd, "report"),
          PLAYWRIGHT_PREVIEW_DEPLOYMENT_URL: "",
          ACTIONS_ID_TOKEN_REQUEST_TOKEN: "fixture-only",
          ACTIONS_ID_TOKEN_REQUEST_URL: "https://fixture.invalid/id",
          FIXTURE_FAILURE: failure,
          GITHUB_STEP_SUMMARY: join(cwd, "summary.md"),
          GITHUB_OUTPUT: join(cwd, "step-output"),
          PLAYWRIGHT_PREVIEW_REVISION: "fixture-head",
        },
      },
    )
    expect(run.error).toBeUndefined()
    expect(run.status, run.stderr + run.stdout).toBe(failure === "none" ? 0 : 1)
    expect(
      (await readFile(join(cwd, "phases.txt"), "utf8")).trim().split(/\r?\n/),
    ).toEqual(["direct smoke", "broad smoke", "broad journey"])
    const artifact: unknown = JSON.parse(
      await readFile(
        join(cwd, "report", "shared-preview-traffic.json"),
        "utf8",
      ),
    )
    expect(artifact).toMatchObject({
      deployment: "fixture.vercel.app",
      directExit: failure === "direct" ? 1 : 0,
      broadExit: failure === "broad" ? 1 : 0,
      totals: { upstream: 0 },
      files: [],
    })
    expect(await readFile(join(cwd, "summary.md"), "utf8")).toContain(
      "Broad suite requests to runner",
    )
    const output = await readFile(join(cwd, "step-output"), "utf8")
    expect(output).toMatch(/^preview_traffic=.+\n$/)
    expect(JSON.parse(output.slice("preview_traffic=".length))).toEqual({
      deployment: "fixture.vercel.app",
      revision: "fixture-head",
      overview: "No broad-suite requests recorded.",
      details: "",
    })
  },
  90_000,
)
