import { appendFileSync } from "node:fs"
import { expect, test } from "@playwright/test"

test("direct deployment smoke", async ({ baseURL }) => {
  const broad = Boolean(process.env.PLAYWRIGHT_PREVIEW_DEPLOYMENT_URL)
  expect(new URL(baseURL ?? "").hostname).toBe(
    broad ? "127.0.0.1" : "fixture.vercel.app",
  )
  expect(Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN)).toBe(!broad)
  expect(Boolean(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)).toBe(!broad)
  expect(process.env.PLAYWRIGHT_VERCEL_TRUSTED_OIDC).toBe(
    broad ? "false" : "true",
  )
  appendFileSync("phases.txt", broad ? "broad smoke\n" : "direct smoke\n")
  expect(!broad && process.env.FIXTURE_FAILURE === "direct").toBe(false)
})
test("ordinary full-suite journey", () => {
  expect(process.env.PLAYWRIGHT_PREVIEW_DEPLOYMENT_URL).toBe(
    "https://fixture.vercel.app",
  )
  appendFileSync("phases.txt", "broad journey\n")
  expect(process.env.FIXTURE_FAILURE).not.toBe("broad")
})
