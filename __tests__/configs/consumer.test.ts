import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  cpSync,
  mkdtempDisposableSync,
  readFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { ESLint } from "eslint"
import ts from "typescript"
import { assert, expect, it } from "vitest"
import application from "doctorderek-cicd/eslint/application"
import linkProvider from "./linkProvider"

const consumerTimeoutMs = 30_000
const importSource = readFileSync(
  new URL("../fixtures/configs/eslint/imports.js", import.meta.url),
  "utf8",
)
const importFile = ts.createSourceFile(
  "imports.js",
  importSource,
  ts.ScriptTarget.Latest,
)
const imports = importFile.statements.map((statement) => {
  assert(
    ts.isImportDeclaration(statement) &&
      ts.isStringLiteral(statement.moduleSpecifier),
  )
  const { line } = importFile.getLineAndCharacterOfPosition(
    statement.getStart(importFile),
  )
  return { line: line + 1, path: statement.moduleSpecifier.text }
})

function prepareConsumer(directory: string) {
  cpSync(new URL("../fixtures/configs/consumer/", import.meta.url), directory, {
    recursive: true,
  })
  copyFileSync(".gitignore", join(directory, ".gitignore"))
  linkProvider(directory)
}

it.each([
  ["apps/web", "apps/web", "./globals.css"],
  ["apps/web", "apps/web", "@/app/globals.css"],
  ["app", "components", "@/styles/globals.css"],
  ["src", "src", "@/css/tailwind.css"],
  ["src", "src", "@/src/css/tailwind.css"],
] as const)(
  "limits %s components under %s to %s",
  async (webSource, directory, allowedStylesheet) => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: application({
        rootDirectory: process.cwd(),
        webSource,
        allowedStylesheet,
      }),
    })
    const [report] = await eslint.lintText(importSource, {
      filePath: `${directory}/card.js`,
    })
    const permitted = [allowedStylesheet, "react"]
    expect(imports.map(({ path }) => path)).toEqual(
      expect.arrayContaining(permitted),
    )
    const restricted = imports.filter(({ path }) => !permitted.includes(path))
    expect(
      report.messages.map(({ line, ruleId }) => ({ line, ruleId })),
    ).toEqual(
      restricted.map(({ line }) => ({ line, ruleId: "no-restricted-imports" })),
    )
  },
)

it(
  "loads all public subpaths in Node from a separate caller",
  () => {
    using caller = mkdtempDisposableSync(join(tmpdir(), "runtime-consumer-"))
    prepareConsumer(caller.path)
    execFileSync(process.execPath, ["runtime.mjs"], {
      cwd: caller.path,
      timeout: consumerTimeoutMs,
    })
  },
  consumerTimeoutMs,
)

it.each([
  { target: "all public exports", strict: false },
  { target: "strict configuration exports", strict: true },
])(
  "checks $target and rejects invalid formatter and lint inputs",
  ({ strict }) => {
    using caller = mkdtempDisposableSync(join(tmpdir(), "typed-consumer-"))
    prepareConsumer(caller.path)
    const files = ["configuration.mts", "invalidOptions.mts"]
    if (!strict) files.push("preview.mts")
    const project = ts.parseJsonConfigFileContent(
      {
        extends: strict
          ? [
              "doctorderek-cicd/tsconfig/application.json",
              "doctorderek-cicd/tsconfig/strict.json",
            ]
          : "doctorderek-cicd/tsconfig/application.json",
        files,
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
    expect(
      diagnostics.map(({ code, file, start }) => ({
        code,
        filename: file && basename(file.fileName),
        line:
          file &&
          start !== undefined &&
          file.getLineAndCharacterOfPosition(start).line + 1,
      })),
    ).toEqual([
      { code: 2322, filename: "invalidOptions.mts", line: 4 },
      { code: 2561, filename: "invalidOptions.mts", line: 5 },
      { code: 2322, filename: "invalidOptions.mts", line: 6 },
      { code: 2322, filename: "invalidOptions.mts", line: 9 },
      { code: 2322, filename: "invalidOptions.mts", line: 10 },
    ])
  },
  consumerTimeoutMs,
)
