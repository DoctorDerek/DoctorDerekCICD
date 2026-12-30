import { execFileSync } from "node:child_process"
import { copyFileSync, mkdtempDisposableSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { format } from "prettier"
import ts from "typescript"
import { assert, expect, it } from "vitest"
import createPrettierConfig from "doctorderek-cicd/prettier/application"
import linkProvider from "./linkProvider"

const fixtures = new URL("../fixtures/configs/prettier/", import.meta.url)
const source = readFileSync(
  new URL("application.tsx.fixture", fixtures),
  "utf8",
)
const workspace = ["@mapachess/shared", "shared"]
const external = ["zebra", "thirdParty"]
const sortedClasses = "flex px-2 text-white"

function inspectCard(output: string) {
  const { statements } = ts.createSourceFile(
    "card.tsx",
    output,
    ts.ScriptTarget.Latest,
  )
  const imports = statements
    .filter(ts.isImportDeclaration)
    .map(({ moduleSpecifier, importClause }) => {
      assert(ts.isStringLiteral(moduleSpecifier))
      if (!importClause) return [moduleSpecifier.text]
      const { namedBindings } = importClause
      assert(namedBindings && ts.isNamedImports(namedBindings))
      return [
        moduleSpecifier.text,
        ...namedBindings.elements.map(({ name }) => name.text),
      ]
    })
  const [element, classes] = statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => statement.declarationList.declarations)
  const jsx = element.initializer
  assert(jsx && ts.isJsxSelfClosingElement(jsx))
  const [attribute] = jsx.attributes.properties
  assert(ts.isJsxAttribute(attribute) && ts.isIdentifier(attribute.name))
  expect(attribute.name.text).toBe("className")
  assert(attribute.initializer && ts.isStringLiteral(attribute.initializer))
  const call = classes.initializer
  assert(call && ts.isCallExpression(call) && ts.isIdentifier(call.expression))
  expect(call.expression.text).toBe("cx")
  const [argument] = call.arguments
  assert(ts.isStringLiteral(argument))
  return { imports, className: attribute.initializer.text, cx: argument.text }
}

it.each([
  { profile: "application", options: {}, sortCx: true, groupWorkspace: false },
  {
    profile: "explicit opt-out",
    options: { sortCx: false },
    sortCx: false,
    groupWorkspace: false,
  },
  {
    profile: "monorepo",
    options: { workspaceScope: "@mapachess" },
    sortCx: true,
    groupWorkspace: true,
  },
  {
    profile: "existing import group",
    options: { sortCx: true, workspaceImportGroup: "^@mapachess/(.*)$" },
    sortCx: true,
    groupWorkspace: true,
  },
] as const)(
  "sorts imports and classes from an external $profile caller",
  async ({ options, sortCx, groupWorkspace }) => {
    using caller = mkdtempDisposableSync(join(tmpdir(), "formatter-"))
    const original = process.cwd()
    try {
      process.chdir(caller.path)
      const config = createPrettierConfig(options)
      config.parser = "typescript"
      const output = await format(source, config)
      expect(inspectCard(output)).toEqual({
        imports: [
          ["./setup"],
          groupWorkspace ? external : workspace,
          groupWorkspace ? workspace : external,
          ["@/alias", "alias"],
          ["./local", "local"],
        ],
        className: sortedClasses,
        cx: sortCx ? sortedClasses : "text-white flex px-2",
      })
      expect(await format(output, config)).toBe(output)
    } finally {
      process.chdir(original)
    }
  },
)

it("treats workspace scopes literally and rejects paths", () => {
  const group = createPrettierConfig({ workspaceScope: "@a.b" })
  const [pattern] = group.importOrder
  expect("@a.b/shared").toMatch(new RegExp(pattern))
  expect("@axb/shared").not.toMatch(new RegExp(pattern))
  expect(() => createPrettierConfig({ workspaceScope: "@a/b" })).toThrow(
    TypeError,
  )
})

it("loads the preset in the CLI without optional Ember or Oxc plugins", async () => {
  using caller = mkdtempDisposableSync(join(tmpdir(), "prettier-cli-"))
  linkProvider(caller.path)
  copyFileSync(
    new URL("cliConfig.mjs", fixtures),
    join(caller.path, "prettier.config.mjs"),
  )
  const cli = fileURLToPath(import.meta.resolve("prettier/bin/prettier.cjs"))
  const output = execFileSync(
    process.execPath,
    [cli, "--stdin-filepath", "card.tsx"],
    {
      cwd: caller.path,
      input: source,
      encoding: "utf8",
    },
  )
  const config = createPrettierConfig({ sortCx: true })
  config.parser = "typescript"
  expect(output).toBe(await format(source, config))
})

it("detects the loss of import sorting even when Tailwind and a second pass succeed", async () => {
  const config = createPrettierConfig()
  config.parser = "typescript"
  config.plugins = config.plugins?.slice(-1)
  const output = await format(source, config)
  const card = inspectCard(output)
  expect(card.className).toBe(sortedClasses)
  expect(await format(output, config)).toBe(output)
  expect(card.imports[1]).toEqual(["./local", "local"])
})
