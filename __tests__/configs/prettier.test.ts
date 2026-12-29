import { execFileSync } from "node:child_process"
import { mkdtempDisposableSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { format } from "prettier"
import { expect, it } from "vitest"
import createPrettierConfig from "doctorderek-cicd/prettier/application"

const source = `import "./setup"
import { local } from "./local"
import { alias } from "@/alias"
import { thirdParty } from "zebra"
import { shared } from "@mapachess/shared"

export const element = <div className="text-white flex px-2" />
export const classes = cx("text-white flex px-2")
`

const workspace = 'import { shared } from "@mapachess/shared"'
const external = 'import { thirdParty } from "zebra"'

it.each([
  { profile: "application", options: {}, sortCx: false, groupWorkspace: false },
  {
    profile: "site",
    options: { sortCx: true },
    sortCx: true,
    groupWorkspace: false,
  },
  {
    profile: "monorepo",
    options: { sortCx: true, workspaceImportGroup: "^@mapachess/(.*)$" },
    sortCx: true,
    groupWorkspace: true,
  },
])(
  "sorts imports and classes from an external $profile caller",
  async ({ options, sortCx, groupWorkspace }) => {
    using caller = mkdtempDisposableSync(join(tmpdir(), "formatter-"))
    const original = process.cwd()
    try {
      process.chdir(caller.path)
      const config = createPrettierConfig(options)
      config.parser = "typescript"
      const output = await format(source, config)
      expect(output.split("\n").slice(0, 5)).toEqual([
        'import "./setup"',
        groupWorkspace ? external : workspace,
        groupWorkspace ? workspace : external,
        'import { alias } from "@/alias"',
        'import { local } from "./local"',
      ])
      expect(output).toContain('className="flex px-2 text-white"')
      expect(output).toContain(
        sortCx ? 'cx("flex px-2 text-white")' : 'cx("text-white flex px-2")',
      )
      expect(await format(output, config)).toBe(output)
    } finally {
      process.chdir(original)
    }
  },
)

it("loads the preset in the CLI without optional Ember or Oxc plugins", async () => {
  using caller = mkdtempDisposableSync(join(tmpdir(), "prettier-cli-"))
  const preset = import.meta.resolve("doctorderek-cicd/prettier/application")
  writeFileSync(
    join(caller.path, "prettier.config.mjs"),
    `import create from "${preset}"\nexport default create({ sortCx: true })`,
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
  expect(output).toContain('className="flex px-2 text-white"')
  expect(await format(output, config)).toBe(output)
  expect(output.split("\n")[1]).toBe('import { local } from "./local"')
})
