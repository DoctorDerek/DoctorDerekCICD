import { execFileSync } from "node:child_process"
import { cpSync, mkdtempDisposableSync } from "node:fs"
import { tmpdir } from "node:os"
import { basename, join } from "node:path"
import { ESLint } from "eslint"
import ts from "typescript"
import { expect, it } from "vitest"
import webComponentStyling from "doctorderek-cicd/eslint/web-component-styling"
import linkProvider from "./linkProvider"

const consumerTimeoutMs = 30_000

function prepareConsumer(directory: string) {
  cpSync(new URL("../fixtures/configs/consumer/", import.meta.url), directory, {
    recursive: true,
  })
  linkProvider(directory)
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
  "checks $target and rejects invalid formatter options",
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
      { code: 2322, filename: "invalidOptions.mts", line: 3 },
      { code: 2561, filename: "invalidOptions.mts", line: 4 },
    ])
  },
  consumerTimeoutMs,
)
