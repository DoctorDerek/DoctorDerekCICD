import {
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempDisposableSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import ts from "typescript"
import { expect, it } from "vitest"

const application = "doctorderek-cicd/tsconfig/application.json"
const strict = "doctorderek-cicd/tsconfig/strict.json"

function readProject(
  directory: string,
  profiles: string[],
  compilerOptions: ts.CompilerOptions = {},
) {
  const result = ts.parseJsonConfigFileContent(
    { extends: profiles, compilerOptions, include: ["src"] },
    ts.sys,
    directory,
  )
  expect(result.errors).toEqual([])
  return result
}

function installProfiles(directory: string) {
  const provider = join(directory, "node_modules", "doctorderek-cicd")
  mkdirSync(provider, { recursive: true })
  copyFileSync("package.json", join(provider, "package.json"))
  const profiles = join(provider, "configs", "typescript")
  cpSync("configs/typescript", profiles, { recursive: true })
  mkdirSync(join(directory, "src"))
  writeFileSync(join(directory, "excluded.ts"), "const excluded = 1")
  return profiles
}

it("inherits the bundler baseline and keeps file selection and emission local", () => {
  using project = mkdtempDisposableSync(join(tmpdir(), "compiler-profile-"))
  const directory = project.path
  const profiles = installProfiles(directory)
  writeFileSync(join(directory, "src", "value.ts"), "export const value = 1")

  const baseline = readProject(directory, [application])
  expect(baseline.fileNames.map((file) => ts.sys.resolvePath(file))).toEqual([
    ts.sys.resolvePath(join(directory, "src", "value.ts")),
  ])
  expect(baseline.options).toMatchObject({
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    strict: true,
    noEmit: true,
    esModuleInterop: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    isolatedModules: true,
  })

  const build = readProject(directory, [application], {
    noEmit: false,
    declaration: true,
    emitDeclarationOnly: true,
    outDir: "dist",
  })
  const program = ts.createProgram(build.fileNames, build.options)
  expect(ts.getPreEmitDiagnostics(program)).toEqual([])
  expect(program.emit().emitSkipped).toBe(false)
  expect(readFileSync(join(directory, "dist", "value.d.ts"), "utf8")).toContain(
    "declare const value = 1",
  )
  expect(readProject(directory, [application]).options.noEmit).toBe(true)

  const base = join(profiles, "bundler.json")
  writeFileSync(base, JSON.stringify({ compilerOptions: { target: "ES2022" } }))
  expect(readProject(directory, [application]).options.target).toBe(
    ts.ScriptTarget.ES2022,
  )
})

it("rejects explicit undefined only with the exact optional overlay", () => {
  using project = mkdtempDisposableSync(join(tmpdir(), "optional-properties-"))
  installProfiles(project.path)
  writeFileSync(
    join(project.path, "src", "example.ts"),
    [
      "type Options = { label?: string }",
      "export const omitted: Options = {}",
      "export const explicit: Options = { label: undefined }",
    ].join("\n"),
  )

  function diagnostics(profiles: string[]) {
    const { fileNames, options } = readProject(project.path, profiles)
    const program = ts.createProgram(fileNames, options)
    return ts
      .getPreEmitDiagnostics(program)
      .map((diagnostic) => diagnostic.code)
  }

  expect(diagnostics([application])).toEqual([])
  expect(diagnostics([application, strict])).toEqual([2375])
})
