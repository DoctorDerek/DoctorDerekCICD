import sorter from "@ianvs/prettier-plugin-sort-imports"
import defaults from "../../.prettierrc.json" with { type: "json" }

export default function createPrettierConfig({
  sortCx = false,
  workspaceImportGroup,
} = {}) {
  const importOrder = ["^@/(.*)$", "^[./]"]
  if (workspaceImportGroup) importOrder.unshift(workspaceImportGroup)

  const config = {
    semi: defaults.semi,
    importOrder,
    plugins: [
      {
        name: "@ianvs/prettier-plugin-sort-imports",
        options: sorter.options,
        parsers: {
          babel: sorter.parsers.babel,
          "babel-ts": sorter.parsers["babel-ts"],
          flow: sorter.parsers.flow,
          typescript: sorter.parsers.typescript,
          vue: sorter.parsers.vue,
        },
      },
      import.meta.resolve("prettier-plugin-tailwindcss"),
    ],
  }
  if (sortCx) config.tailwindFunctions = ["cx"]
  return config
}
