import { createServer } from "node:http"
import { expect, test as base } from "@playwright/test"
import createPreviewTest from "doctorderek-cicd/playwright"
import { listen, stop } from "./loopback"

const test = createPreviewTest(base)

test.use({
  baseURL: async ({}, use, testInfo) => {
    const control = process.env.PLAYWRIGHT_SHARING_CONTROL
    const response = await fetch(
      control + "/" + testInfo.project.name + "/shared/origin",
    )
    expect(response.ok).toBe(true)
    const localOrigin = await response.text()
    const previousBase = process.env.PLAYWRIGHT_TEST_BASE_URL
    process.env.PLAYWRIGHT_TEST_BASE_URL = localOrigin
    try {
      await use(localOrigin)
    } finally {
      if (previousBase === undefined)
        delete process.env.PLAYWRIGHT_TEST_BASE_URL
      else process.env.PLAYWRIGHT_TEST_BASE_URL = previousBase
    }
  },
})

test("suppresses cross-origin feedback scripts on a shared Preview", async ({
  page,
}) => {
  const received: { skip: boolean; authenticated: boolean }[] = []
  const feedback = createServer((request, response) => {
    const skip = request.headers["x-vercel-skip-toolbar"] === "1"
    received.push({
      skip,
      authenticated: "x-vercel-trusted-oidc-idp-token" in request.headers,
    })
    response.writeHead(skip ? 204 : 200, {
      "content-type": "application/javascript",
    })
    response.end(
      skip ? undefined : 'document.body.dataset.fixtureToolbar = "visible"',
    )
  })
  const origin = await listen(feedback)
  try {
    await page.goto("/")
    await page.addScriptTag({ url: new URL("/feedback.js", origin).href })
    expect(received).toEqual([{ skip: true, authenticated: false }])
    await expect(page.locator("body")).not.toHaveAttribute(
      "data-fixture-toolbar",
      "visible",
    )
  } finally {
    await stop(feedback)
  }
})
