import { mkdirSync, symlinkSync } from "node:fs"
import { join } from "node:path"

export default function linkProvider(directory: string) {
  const modules = join(directory, "node_modules")
  mkdirSync(modules)
  symlinkSync(process.cwd(), join(modules, "doctorderek-cicd"), "junction")
}
