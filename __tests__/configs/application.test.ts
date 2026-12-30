import { readFileSync } from "node:fs"
import { ESLint } from "eslint"
import { describe, expect, it, vi } from "vitest"
import application from "../../configs/eslint/application"

const fixtures = new URL("../fixtures/configs/eslint/", import.meta.url)
const diagnostics = readFileSync(
  new URL("diagnostics.tsx.fixture", fixtures),
  "utf8",
)
const syntax = readFileSync(new URL("syntax.ts.fixture", fixtures), "utf8")
const unused = readFileSync(
  new URL("unusedVariables.ts.fixture", fixtures),
  "utf8",
)

describe.each([
  { webSource: "app", web: "components", stylesheet: "@/styles/globals.css" },
  { webSource: "src", web: "src", stylesheet: "@/css/tailwind.css" },
  { webSource: "apps/web", web: "apps/web/app", stylesheet: "./globals.css" },
] as const)("$webSource", ({ webSource, web, stylesheet }) => {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: application({
      rootDirectory: process.cwd(),
      webSource,
      allowedStylesheet: stylesheet,
    }),
  })

  it("keeps typed, framework and component findings advisory", async () => {
    const [result] = await eslint.lintText(diagnostics, {
      filePath: `${web}/card.tsx`,
    })
    expect(result.errorCount).toBe(0)
    expect(result.messages.map(({ ruleId }) => ruleId)).toEqual(
      expect.arrayContaining([
        "@typescript-eslint/no-explicit-any",
        "@next/next/no-sync-scripts",
        "no-restricted-syntax",
      ]),
    )
  })

  it("preserves fatal syntax errors and root ignores", async () => {
    const [result] = await eslint.lintText(syntax, {
      filePath: `${web}/invalid.ts`,
    })
    expect(result.fatalErrorCount).toBe(1)
    expect(result.errorCount).toBe(1)
    expect(await eslint.isPathIgnored("coverage/example.ts")).toBe(true)
    const root = webSource === "apps/web" ? "apps/web/" : ""
    expect(await eslint.isPathIgnored(root + "next-env.d.ts")).toBe(true)
    expect(await eslint.isPathIgnored(root + ".next/types/routes.ts")).toBe(
      true,
    )
  })

  it.each(["ts", "tsx", "mts", "cts"])(
    "checks unused arguments in .%s",
    async (extension) => {
      const [result] = await eslint.lintText(unused, {
        filePath: `scripts/example.${extension}`,
      })
      expect(result.errorCount).toBe(0)
      expect(
        result.messages
          .filter(
            ({ ruleId }) => ruleId === "@typescript-eslint/no-unused-vars",
          )
          .map(({ line }) => line),
      ).toEqual([2, 3])
    },
  )
})

function workspaceLint() {
  return new ESLint({
    overrideConfigFile: true,
    overrideConfig: application({
      rootDirectory: process.cwd(),
      webSource: "apps/web",
      allowedStylesheet: "./globals.css",
    }),
  })
}

it("selects the standalone presets for the ESLint 10 path", async ({
  onTestFinished,
}) => {
  const version = vi.spyOn(ESLint, "version", "get").mockReturnValue("10.0.0")
  onTestFinished(() => version.mockRestore())
  const eslint = workspaceLint()
  const [web] = await eslint.lintText(diagnostics, {
    filePath: "apps/web/app/card.tsx",
  })
  expect(web.messages.map(({ ruleId }) => ruleId)).toEqual([
    "@typescript-eslint/no-explicit-any",
    "@next/next/no-sync-scripts",
    "no-restricted-syntax",
  ])
  const source = readFileSync(new URL("metro.js.fixture", fixtures), "utf8")
  const [metro] = await eslint.lintText(source, {
    filePath: "apps/mobile/metro.config.js",
  })
  const [script] = await eslint.lintText(source, {
    filePath: "scripts/check.mjs",
  })
  expect(metro.messages).toEqual([])
  expect(script.messages.map(({ ruleId }) => ruleId)).toContain("no-undef")
})

it("lints workspace TypeScript without leaking web rules onto native files", async () => {
  const eslint = workspaceLint()
  const [native] = await eslint.lintText(diagnostics, {
    filePath: "apps/mobile/card.tsx",
  })
  expect(native.messages.map(({ ruleId }) => ruleId)).toEqual([
    "@typescript-eslint/no-explicit-any",
  ])
})
