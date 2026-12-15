import { readFileSync } from "node:fs"
import { Script } from "node:vm"
import { expect, it, vi } from "vitest"

const workflow = readFileSync(".github/workflows/lighthouse.yml", "utf8")
const source = workflow.split("script: |")[1].split("\n      - name:")[0]
const waitForProduction = new Script("(async () => {\n" + source + "\n})()")
const context = { repo: { owner: "owner", repo: "game" }, sha: "revision" }
const creator = { login: "vercel[bot]" }
const unaffected = {
  creator,
  environment: "Production",
  state: "inactive",
  description: "Skipped - Not affected",
} satisfies Status
const deployed = {
  creator,
  state: "success",
  environment_url: "https://game.vercel.app/",
} satisfies Status

type Status = {
  state:
    "pending" | "in_progress" | "inactive" | "success" | "failure" | "error"
  creator?: { login: string }
  environment?: string
  description?: string
  environment_url?: string
}

function poll(...statuses: (Status | undefined)[]) {
  const listDeployments = vi.fn(async () => ({
    data: [
      { id: 1, creator: { login: "another-bot" } },
      { id: 2, creator },
    ],
  }))
  const listDeploymentStatuses = vi.fn(async () => {
    const status = statuses.length > 1 ? statuses.shift() : statuses[0]
    return { data: status ? [status] : [] }
  })
  const setOutput = vi.fn()
  const write = vi.fn()
  const addRaw = vi.fn(() => ({ write }))
  const waits: number[] = []
  const result: Promise<void> = waitForProduction.runInNewContext({
    URL,
    context,
    github: { rest: { repos: { listDeployments, listDeploymentStatuses } } },
    core: { info: vi.fn(), setOutput, summary: { addRaw, write } },
    setTimeout: (resume: () => void, milliseconds: number) => {
      waits.push(milliseconds)
      resume()
    },
  })
  return {
    result,
    listDeployments,
    listDeploymentStatuses,
    setOutput,
    addRaw,
    write,
    waits,
  }
}

it("explains an unaffected production project without waiting or authorizing measurements", async () => {
  const run = poll(unaffected)
  await run.result
  expect(run.listDeployments).toHaveBeenCalledWith(
    expect.objectContaining({
      ...context.repo,
      sha: context.sha,
      environment: "Production",
    }),
  )
  expect(run.listDeploymentStatuses).toHaveBeenCalledWith({
    ...context.repo,
    deployment_id: 2,
    per_page: 1,
  })
  expect(run.waits).toEqual([])
  expect(run.setOutput).not.toHaveBeenCalled()
  expect(run.addRaw).toHaveBeenCalledWith(
    expect.stringMatching(/Lighthouse skipped.*unaffected.*unchanged/),
  )
  expect(run.write).toHaveBeenCalledOnce()
})

it("stops polling when Vercel confirms a skip after a pending status", async () => {
  const run = poll({ state: "pending" }, unaffected)
  await run.result
  expect(run.waits).toHaveLength(1)
  expect(run.setOutput).not.toHaveBeenCalled()
  expect(run.write).toHaveBeenCalledOnce()
})

it("waits for a status and enables measurement only after production is ready", async () => {
  const run = poll(undefined, { state: "pending" }, deployed)
  await run.result
  expect(run.waits).toHaveLength(2)
  expect(run.setOutput).toHaveBeenCalledExactlyOnceWith("ready", "true")
  expect(run.write).not.toHaveBeenCalled()
})

it.each([
  { ...unaffected, description: "Superseded" },
  { ...unaffected, creator: { login: "another-bot" } },
  { ...unaffected, environment: "Preview" },
  { ...unaffected, state: "in_progress" },
] satisfies Status[])(
  "keeps waiting for an unconfirmed skip %o",
  async (status) => {
    const run = poll(status, deployed)
    await run.result
    expect(run.waits).toHaveLength(1)
    expect(run.setOutput).toHaveBeenCalledExactlyOnceWith("ready", "true")
    expect(run.write).not.toHaveBeenCalled()
  },
)

it.each(["failure", "error"] as const)(
  "fails immediately on %s even with a skip description",
  async (state) => {
    const run = poll({ ...unaffected, state })
    await expect(run.result).rejects.toThrow("finished with " + state)
    expect(run.setOutput).not.toHaveBeenCalled()
    expect(run.waits).toEqual([])
    expect(run.write).not.toHaveBeenCalled()
  },
)

it.each(["http://game.vercel.app/", "https://game.vercel.app.example.org/"])(
  "never authorizes measurement for %s",
  async (environment_url) => {
    const run = poll({ ...deployed, environment_url })
    await expect(run.result).rejects.toThrow("Untrusted Vercel Production")
    expect(run.setOutput).not.toHaveBeenCalled()
  },
)

it("retains the 15-minute deadline for unresolved deployments", async () => {
  const run = poll({ state: "pending" })
  await expect(run.result).rejects.toThrow("did not succeed within 15 minutes")
  expect(run.waits).toEqual(Array(15).fill(60_000))
  expect(run.setOutput).not.toHaveBeenCalled()
  expect(run.write).not.toHaveBeenCalled()
})
