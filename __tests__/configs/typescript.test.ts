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
import { assert, expect, it } from "vitest"

const application = "doctorderek-cicd/tsconfig/application.json"
const strict = "doctorderek-cicd/tsconfig/strict.json"
const fixtures = new URL("../fixtures/configs/typescript/", import.meta.url)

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
  return profiles
}

it("inherits the bundler baseline and keeps file selection and emission local", () => {
  using project = mkdtempDisposableSync(join(tmpdir(), "compiler-profile-"))
  const directory = project.path
  const profiles = installProfiles(directory)
  const value = new URL("value.ts", fixtures)
  copyFileSync(value, join(directory, "src", "value.ts"))
  copyFileSync(value, join(directory, "excluded.ts"))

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
  const declaration = join(directory, "dist", "value.d.ts")
  const { statements } = ts.createSourceFile(
    declaration,
    readFileSync(declaration, "utf8"),
    ts.ScriptTarget.Latest,
  )
  expect(statements).toHaveLength(1)
  const [statement] = statements
  assert(ts.isVariableStatement(statement))
  expect(statement.modifiers?.map(({ kind }) => kind)).toEqual([
    ts.SyntaxKind.ExportKeyword,
    ts.SyntaxKind.DeclareKeyword,
  ])
  expect(statement.declarationList.flags & ts.NodeFlags.Const).toBeTruthy()
  expect(statement.declarationList.declarations).toHaveLength(1)
  const [{ name, initializer }] = statement.declarationList.declarations
  assert(ts.isIdentifier(name))
  expect(name.text).toBe("value")
  assert(initializer && ts.isNumericLiteral(initializer))
  expect(initializer.text).toBe("1")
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
  copyFileSync(
    new URL("optionalProperties.mts", fixtures),
    join(project.path, "src", "optionalProperties.mts"),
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
