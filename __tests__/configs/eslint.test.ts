import { ESLint } from "eslint"
import tseslint from "typescript-eslint"
import { expect, it } from "vitest"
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

async function rulesFor(source: string, filePath = "app/component.tsx") {
  const [report] = await eslint.lintText(source, { filePath })
  return report.messages.map((message) => message.ruleId)
}

it.each([
  "@mui/material",
  "@emotion/react",
  "styled-components",
  "styled-components/native",
  "./card.css",
  "@/styles/globals.css",
])("blocks the restricted import %s", async (path) => {
  expect(await rulesFor(`import "${path}"`)).toEqual(["no-restricted-imports"])
})

it("allows only the consumer's stylesheet and ordinary imports", async () => {
  expect(await rulesFor('import "./globals.css"; import "react"')).toEqual([])
})

it.each([
  '{ color: "red" }',
  '{ "color": "red" } as const',
  '{ color: "red" } satisfies CSSProperties',
  'active ? { color: "red" } : runtime',
  'active && { color: "red" }',
])("rejects static DOM styling under %s", async (expression) => {
  expect(await rulesFor(`<div style={${expression}} />`)).toEqual([
    "no-restricted-syntax",
  ])
})

it.each([
  '<div style={{ "--width": width }} />',
  "<div style={runtime} />",
  '<Card style={{ color: "red" }} />',
])("permits %s", async (element) => {
  expect(await rulesFor(element)).toEqual([])
})

it.each([
  "app/card.test.tsx",
  "app/card.spec.tsx",
  "app/generated/card.tsx",
  "mobile/card.tsx",
])("preserves the exclusion of %s", async (file) => {
  expect(await rulesFor('import "./card.css"', file)).toEqual([])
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

it.each([
  ["export const read = (_ignored: number) => 1", []],
  ["export const read = (ignored: number) => 1", [unusedRule]],
  ["export const read = (_used: number) => _used", [unusedRule]],
  ["const { secret, ...visible } = data; export { visible }", []],
] as const)(
  "applies game argument and rest rules to %s",
  async (source, expected) => {
    expect(await rulesFor(source, "game/example.ts")).toEqual(expected)
  },
)
