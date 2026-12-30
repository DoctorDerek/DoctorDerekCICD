import type { Config } from "prettier"

type ApplicationOptions = {
  sortCx?: boolean
  workspaceImportGroup?: string
}

export default function createPrettierConfig(
  options?: ApplicationOptions,
): Config
