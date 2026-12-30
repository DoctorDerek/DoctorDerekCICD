import type { Config } from "prettier"

type ApplicationOptions = {
  workspaceScope?: `@${string}`
  sortCx?: boolean
  workspaceImportGroup?: string
}

export default function createPrettierConfig(
  options?: ApplicationOptions,
): Config & { importOrder: string[] }
