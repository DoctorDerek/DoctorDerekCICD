import { defineConfig } from "@playwright/test"

const traceMode = process.env.PREVIEW_FIXTURE_TRACE === "on" ? "on" : "off"

export default defineConfig({
  testDir: ".",
  testMatch: "preview.spec.ts",
  workers: 1,
  retries: 0,
  timeout: Number(process.env.PREVIEW_FIXTURE_TIMEOUT_MS ?? 30_000),
  reporter: "line",
  outputDir: process.env.PREVIEW_FIXTURE_OUTPUT,
  use: {
    baseURL:
      process.env.PREVIEW_FIXTURE_BASE_URL ||
      "https://synthetic-preview.vercel.app",
    trace:
      process.env.PREVIEW_FIXTURE_TRACE_OBJECT === "true"
        ? { mode: traceMode }
        : traceMode,
    extraHTTPHeaders: { "x-existing-header": "preserved" },
  },
})
