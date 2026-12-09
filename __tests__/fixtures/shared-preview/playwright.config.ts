import { defineConfig } from "@playwright/test"

export default defineConfig({
  globalSetup: "./harness.ts",
  testDir: ".",
  testMatch: ["sharing.spec.ts", "toolbar.spec.ts"],
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 90_000,
  reporter: "list",
  outputDir: "repomix-temp.shared-preview-proof",
  projects: [
    { name: "chromium", use: { browserName: "chromium" } },
    {
      name: "firefox",
      dependencies: ["chromium"],
      use: { browserName: "firefox" },
    },
    {
      name: "webkit",
      dependencies: ["firefox"],
      use: { browserName: "webkit" },
    },
  ],
})
