import { execFileSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempDisposableSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ESLint } from "eslint"
import ts from "typescript"
import { expect, it } from "vitest"
import webComponentStyling from "doctorderek-cicd/eslint/web-component-styling"

const consumerTimeoutMs = 30_000
const previewImports = `
import preview from "doctorderek-cicd/playwright"
import run from "doctorderek-cicd/shared-preview"
`
const configImports = `
import format from "doctorderek-cicd/prettier/application"
import styling from "doctorderek-cicd/eslint/web-component-styling"
import unused from "doctorderek-cicd/eslint/typescript-unused-variables.json" with { type: "json" }
import bundler from "doctorderek-cicd/tsconfig/bundler.json" with { type: "json" }
import application from "doctorderek-cicd/tsconfig/application.json" with { type: "json" }
import strict from "doctorderek-cicd/tsconfig/strict.json" with { type: "json" }

const config = format({ sortCx: true, workspaceImportGroup: "^@workspace/" })
const web = styling({
  name: "example/web-component-styling",
  files: ["src/**/*.tsx"],
  allowedStylesheet: "@/app/globals.css",
})
`

function linkProvider(directory: string) {
  const modules = join(directory, "node_modules")
  mkdirSync(modules)
  symlinkSync(process.cwd(), join(modules, "doctorderek-cicd"), "junction")
}

it.each([
  ["apps/web", "apps/web", "./globals.css"],
  ["apps/web", "apps/web", "@/app/globals.css"],
  ["{app,components}", "components", "@/styles/globals.css"],
  ["src", "src", "@/css/tailwind.css"],
  ["src", "src", "@/src/css/tailwind.css"],
] as const)(
  "limits %s components under %s to %s",
  async (scope, directory, allowedStylesheet) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: webComponentStyling({
        name: "consumer/web-component-styling",
        files: [`${scope}/**/*.{js,jsx,ts,tsx}`],
        allowedStylesheet,
      }),
    })
    const [report] = await eslint.lintText(
      `import "${allowedStylesheet}"\nimport "./local.css"`,
      { filePath: `${directory}/card.js` },
    )
    expect(report.messages).toMatchObject([
      { line: 2, ruleId: "no-restricted-imports" },
    ])
  },
)

it(
  "loads all public subpaths in Node from a separate caller",
  () => {
    using caller = mkdtempDisposableSync(join(tmpdir(), "runtime-consumer-"))
    linkProvider(caller.path)
    const entry = join(caller.path, "consumer.mjs")
    writeFileSync(
      entry,
      previewImports +
        configImports +
        `
import assert from "node:assert/strict"
assert.equal(typeof preview, "function")
assert.equal(typeof run, "function")
assert.equal(config.semi, false)
assert.equal(web.rules["no-restricted-syntax"][0], "error")
assert.equal(unused.argsIgnorePattern, "^_")
assert.equal(bundler.compilerOptions.noEmit, true)
assert.equal(application.compilerOptions.isolatedModules, true)
assert.equal(strict.compilerOptions.exactOptionalPropertyTypes, true)
`,
    )
    execFileSync(process.execPath, [entry], {
      cwd: caller.path,
      timeout: consumerTimeoutMs,
    })
  },
  consumerTimeoutMs,
)

it.each([
  {
    target: "all public exports",
    imports: previewImports + configImports,
    strict: false,
  },
  {
    target: "strict configuration exports",
    imports: configImports,
    strict: true,
  },
])(
  "checks $target and rejects invalid formatter options",
  ({ imports, strict }) => {
    using caller = mkdtempDisposableSync(join(tmpdir(), "typed-consumer-"))
    linkProvider(caller.path)
    const entry = join(caller.path, "consumer.mts")
    writeFileSync(
      entry,
      imports +
        `
format({ sortCx: "yes" })
format({ workspaceImports: "^@workspace/" })
`,
    )
    const project = ts.parseJsonConfigFileContent(
      {
        extends: strict
          ? [
              "doctorderek-cicd/tsconfig/application.json",
              "doctorderek-cicd/tsconfig/strict.json",
            ]
          : "doctorderek-cicd/tsconfig/application.json",
        files: ["consumer.mts"],
        compilerOptions: {
          noUncheckedIndexedAccess: strict,
          types: ["node"],
          typeRoots: [join(process.cwd(), "node_modules/@types")],
        },
      },
      ts.sys,
      caller.path,
    )
    expect(project.errors).toEqual([])
    const program = ts.createProgram(project.fileNames, project.options)
    const diagnostics = ts.getPreEmitDiagnostics(program)
    expect(diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      2322, 2561,
    ])
  },
  consumerTimeoutMs,
)
