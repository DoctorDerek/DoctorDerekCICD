import { readFileSync } from "node:fs"
import { ESLint, type Linter } from "eslint"
import tseslint from "typescript-eslint"
import { beforeAll, describe, expect, it } from "vitest"
import unused from "doctorderek-cicd/eslint/typescript-unused-variables.json" with { type: "json" }
import webComponentStyling from "doctorderek-cicd/eslint/web-component-styling"

const styling = webComponentStyling({
  name: "example/web-component-styling",
  files: ["app/**/*.{js,jsx,ts,tsx}"],
  allowedStylesheet: "./globals.css",
})
const unusedRule = "@typescript-eslint/no-unused-vars"
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    {
      files: ["**/*.{js,jsx,ts,tsx}"],
      languageOptions: {
        parser: tseslint.parser,
        parserOptions: { tsconfigRootDir: process.cwd() },
      },
    },
    styling,
    {
      files: ["game/**/*.ts"],
      plugins: { "@typescript-eslint": tseslint.plugin },
      rules: { [unusedRule]: ["error", unused] },
    },
  ],
})

const fixtures = new URL("../fixtures/configs/eslint/", import.meta.url)
const imports = readFileSync(new URL("imports.js", fixtures), "utf8")

const restrictedImport = "no-restricted-imports"
const staticStyle = "no-restricted-syntax"
type Rule = typeof restrictedImport | typeof staticStyle | typeof unusedRule

function checkExamples(
  source: string,
  filePath: string,
  examples: [name: string, rule: Rule | null][],
) {
  describe(filePath, () => {
    let messages: Linter.LintMessage[]
    beforeAll(async () => {
      expect(source.trimEnd().split(/\r?\n/)).toHaveLength(examples.length)
      const [report] = await eslint.lintText(source, { filePath })
      expect(report.fatalErrorCount).toBe(0)
      messages = report.messages
    })

    it.each(
      examples.map(([name, rule], index) => ({ name, rule, line: index + 1 })),
    )("$name on line $line", ({ line, rule }) => {
      const actual = messages
        .filter((message) => message.line === line)
        .map((message) => message.ruleId)
      expect(actual).toEqual(rule === null ? [] : [rule])
    })
  })
}

checkExamples(imports, "app/component.tsx", [
  ["blocks Material UI", restrictedImport],
  ["blocks Emotion", restrictedImport],
  ["blocks styled-components", restrictedImport],
  ["blocks styled-components subpaths", restrictedImport],
  ["blocks local card styles", restrictedImport],
  ["blocks the styles directory's global CSS", restrictedImport],
  ["allows the configured stylesheet", null],
  ["allows React", null],
  ["blocks the app directory's global CSS", restrictedImport],
  ["blocks the CSS directory's Tailwind entry", restrictedImport],
  ["blocks the source directory's Tailwind entry", restrictedImport],
  ["blocks other local styles", restrictedImport],
])

checkExamples(
  readFileSync(new URL("componentStyles.tsx.fixture", fixtures), "utf8"),
  "app/component.tsx",
  [
    ["rejects an identifier key", staticStyle],
    ["rejects a quoted property with a const assertion", staticStyle],
    ["rejects a satisfies expression", staticStyle],
    ["rejects a conditional expression", staticStyle],
    ["rejects a logical expression", staticStyle],
    ["permits a CSS custom property", null],
    ["permits a runtime style", null],
    ["permits a component prop", null],
  ],
)

checkExamples(
  readFileSync(new URL("unusedVariables.ts.fixture", fixtures), "utf8"),
  "game/example.ts",
  [
    ["allows an unused prefixed parameter", null],
    ["reports an unused unprefixed parameter", unusedRule],
    ["reports a referenced prefixed parameter", unusedRule],
    ["allows a sibling of a rest binding", null],
  ],
)

it.each([
  "app/card.test.tsx",
  "app/card.spec.tsx",
  "app/generated/card.tsx",
  "mobile/card.tsx",
])("preserves the exclusion of %s", async (filePath) => {
  const [report] = await eslint.lintText(imports, { filePath })
  expect(report.messages).toEqual([])
})

it.each([{ files: [] }, { files: [" "] }, { files: ["!app/**"] }])(
  "requires positive file patterns for $files",
  ({ files }) => {
    expect(() =>
      webComponentStyling({
        name: "test/web-component-styling",
        files,
        allowedStylesheet: "./globals.css",
      }),
    ).toThrow("positive file patterns")
  },
)

it("rejects patterns that could silently allow other stylesheets", () => {
  expect(() =>
    webComponentStyling({
      name: "test/web-component-styling",
      files: ["app/**/*.ts"],
      allowedStylesheet: "./*.css",
    }),
  ).toThrow("literal stylesheet")
})
