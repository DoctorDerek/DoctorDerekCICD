import { readFileSync } from "node:fs"
import { Script } from "node:vm"
import { expect, it, vi } from "vitest"
import previewTrafficComment from "@/scripts/playwright/previewTrafficComment"
import previewTrafficSummary from "@/scripts/playwright/previewTrafficSummary"
import type { FileTraffic } from "@/scripts/playwright/servePreviewFiles"

const workflow = readFileSync(".github/workflows/playwright.yml", "utf8")
const step = workflow
  .split("- name: Post Playwright PR Comment")[1]
  .split("- name: Enforce Playwright Result")[0]
const script = new Script(
  "(async () => {\n" + step.split("script: |")[1] + "\n})()",
)
const revision = "fixture-sha"
const deployment = "fixture.vercel.app"
const row: FileTraffic = {
  kind: "pack",
  requests: 2,
  upstream: 2,
  upstreamGets: 2,
  reused: 0,
  failures: 1,
  decisions: { "zero-freshness": 2 },
  failureReasons: { "client-closed": 1 },
}
const metrics = {
  revision,
  deployment,
  overview: previewTrafficComment(row, [row]),
  details: previewTrafficSummary([row]).trimEnd(),
}
const header = "### 🎭 Playwright"
type Comment = { body: string; comment_id?: number; issue_number?: number }
async function post({
  shared = true,
  traffic = JSON.stringify(metrics),
  previous = "",
  head = revision,
  state = "open",
  output = "Running 2 tests using 2 workers\n  2 passed (1.2s)",
  exit = "0",
}: {
  shared?: boolean
  traffic?: string
  previous?: string
  head?: string
  state?: string
  output?: string
  exit?: string
} = {}) {
  const createComment = vi.fn<(input: Comment) => Promise<void>>()
  const updateComment = vi.fn<(input: Comment) => Promise<void>>()
  const comments = [
    { id: 1, user: { login: "author" }, body: header },
    { id: 2, user: { login: "other[bot]" }, body: header },
    { id: 3, user: { login: "github-actions[bot]" }, body: "### Vitest" },
    { id: 4, user: { login: "github-actions[bot]" }, body: previous },
  ]
  const get = vi.fn(async () => ({ data: { state, head: { sha: head } } }))
  const listComments = vi.fn()
  const github = {
    paginate: vi.fn(async () => comments),
    rest: {
      issues: { createComment, updateComment, listComments },
      pulls: { get },
    },
  }
  const env = {
    SHARED_PREVIEW: String(shared),
    PREVIEW_TRAFFIC: traffic,
    PLAYWRIGHT_OUTPUT_FILE: "test-output",
    PLAYWRIGHT_EXIT_CODE: exit,
    PLAYWRIGHT_PREVIEW_URL: "https://" + deployment + "/",
    PULL_REQUEST_NUMBER: "27",
    GITHUB_RUN_NUMBER: "50",
    GITHUB_RUN_ATTEMPT: "2",
  }
  await script.runInNewContext({
    URL,
    github,
    context: {
      payload: { deployment: { sha: revision } },
      repo: { owner: "fixture", repo: "game" },
      runId: 908,
      serverUrl: "https://github.com",
    },
    process: { env },
    require: (module: string) => {
      if (module !== "fs") throw new Error("Unexpected action dependency")
      return { existsSync: () => true, readFileSync: () => output }
    },
  })
  return { createComment, updateComment, get }
}

it("uses the workflow's shared-run output for a single expandable Playwright comment", async () => {
  expect(step).toContain(
    "PREVIEW_TRAFFIC: ${{ steps.playwright.outputs.preview_traffic }}",
  )
  const { createComment, updateComment } = await post()
  expect(updateComment).not.toHaveBeenCalled()
  expect(createComment).toHaveBeenCalledOnce()
  const [{ body, issue_number }] = createComment.mock.calls[0]
  expect(issue_number).toBe(27)
  expect(body).toContain("2 passed (1.2s)")
  expect(body).toContain("| 2 | 0 | 2 | 0.0% |")
  expect(body).toContain("All 2 requests for one pack went upstream.")
  expect(body).toContain("ℹ️ 1 client connection closed early.")
  expect(body).not.toContain("delivery failure")
  expect(body).toContain("Delivery interruptions")
  expect(body).toContain("<details>\n<summary>Delivery by file class</summary>")
  expect(body).toContain("| pack | zero-freshness × 2 | client-closed × 1 |")
  expect(body).toContain(
    "https://github.com/fixture/game/actions/runs/908/attempts/2",
  )
  expect(body).toContain("https://fixture.vercel.app)")
  expect(body).toContain("completed successfully")
})

it("distinguishes retry passes from first-attempt passes in a shared run", async () => {
  const { updateComment } = await post({
    previous: header,
    output: [
      "Running 6 tests using 2 workers",
      "  6 passed (11.6s)",
      "Running 918 tests using 2 workers",
      "  24 flaky",
      "  894 passed (46.9m)",
    ].join("\n"),
  })
  const [{ body }] = updateComment.mock.calls[0]
  expect(body).toContain("Playwright passed with retries.")
  expect(body).toContain("6 passed on first attempt (11.6s)")
  expect(body).toContain("24 passed on retry")
  expect(body).toContain("894 passed on first attempt (46.9m)")
  expect(body).not.toMatch(/completed successfully|flaky/)
})

it.each([
  ["1", "Playwright failed"],
  ["", "Playwright did not complete"],
])(
  "keeps the exit result authoritative when some tests recover %#",
  async (exit, status) => {
    const { createComment } = await post({
      exit,
      output: "1 failed\n1 flaky\n3 passed",
    })
    const [{ body }] = createComment.mock.calls[0]
    expect(body).toContain(status)
    expect(body).toContain("1 failed")
    expect(body).toContain("1 passed on retry")
    expect(body).not.toContain("Playwright passed")
  },
)

it("updates the existing result and keeps private failure text out of the shared comment", async () => {
  const { createComment, updateComment } = await post({
    previous: header + "\nold result",
    exit: "1",
    output: "Error: https://private.example/secret?token=private\n1 failed",
  })
  expect(createComment).not.toHaveBeenCalled()
  expect(updateComment).toHaveBeenCalledOnce()
  const [{ body, comment_id }] = updateComment.mock.calls[0]
  expect(comment_id).toBe(4)
  expect(body).toContain("Playwright failed")
  expect(body).toContain("1 failed")
  expect(body).toContain("SMARTCDN")
  expect(body).not.toMatch(/private|secret|old result/)
})

it.each([
  "",
  "malformed",
  JSON.stringify({ ...metrics, revision: "older" }),
  JSON.stringify({ ...metrics, deployment: "another.vercel.app" }),
  JSON.stringify({ ...metrics, details: "[link](https://private.example)" }),
  JSON.stringify({ ...metrics, overview: "@someone" }),
  JSON.stringify({ ...metrics, overview: "" }),
])(
  "never substitutes zeroes for unavailable or mismatched traffic %#",
  async (traffic) => {
    const { createComment } = await post({
      traffic,
      exit: "",
      output: "private output",
    })
    const [{ body }] = createComment.mock.calls[0]
    expect(body).toContain("did not complete")
    expect(body).toContain("Runner measurements unavailable.")
    expect(body).not.toMatch(/0\.0%|<details>|private|someone/)
  },
)

it("shows an observed empty run without a percentage or an empty disclosure", async () => {
  const { createComment } = await post({
    traffic: JSON.stringify({
      revision,
      deployment,
      overview: previewTrafficComment({ ...row, requests: 0 }, []),
      details: "",
    }),
  })
  const [{ body }] = createComment.mock.calls[0]
  expect(body).toContain("No broad-suite requests recorded.")
  expect(body).not.toMatch(/unavailable|<details>|%/)
})

it.each([
  { head: "later" },
  { state: "closed" },
  { previous: header + "\n<!-- shared-preview:51:1 -->" },
  { previous: header + "\n<!-- shared-preview:50:3 -->" },
])("skips superseded runs and closed reviews %#", async (options) => {
  const { createComment, updateComment } = await post(options)
  expect(createComment).not.toHaveBeenCalled()
  expect(updateComment).not.toHaveBeenCalled()
})

it("replaces an earlier attempt of the same run", async () => {
  const { updateComment } = await post({
    previous: header + "\n<!-- shared-preview:50:1 -->",
  })
  expect(updateComment.mock.calls[0][0].body).toContain(
    "<!-- shared-preview:50:2 -->",
  )
})

it("preserves the direct-only comment and ignores stray sharing output", async () => {
  const { createComment, get } = await post({
    shared: false,
    output: "1 flaky\n2 passed (1.2s)",
  })
  expect(get).not.toHaveBeenCalled()
  const [{ body }] = createComment.mock.calls[0]
  expect(body).toContain("Quality check 3 of 3")
  expect(body).toContain("1 flaky")
  expect(body).toContain("2 passed (1.2s)")
  expect(body).toContain(
    "[Open preview deployment](https://fixture.vercel.app/)",
  )
  expect(body).not.toMatch(/SMARTCDN|shared-preview|<details>|View this run/)
})
