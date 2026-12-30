import { createRequire } from "node:module"
import { resolve } from "node:path"
import { configs as next } from "@next/eslint-plugin-next"
import { ESLint, type Linter } from "eslint"
import { defineConfig, globalIgnores } from "eslint/config"
import gitignore from "eslint-config-flat-gitignore"
import prettier from "eslint-config-prettier/flat"
import "eslint-plugin-only-warn"
import tseslint from "typescript-eslint"
import unused from "./typescriptUnusedVariables.json" with { type: "json" }
import webComponentStyling from "./webComponentStyling"

type ApplicationOptions = {
  rootDirectory: string
  webSource: "app" | "src" | "apps/web"
  allowedStylesheet: Parameters<
    typeof webComponentStyling
  >[0]["allowedStylesheet"]
}

const load = createRequire(import.meta.url)
const webFiles = "**/*.{js,jsx,mjs,ts,tsx,mts,cts}"

function nextPresets() {
  const web: Linter.Config[] = load("eslint-config-next/core-web-vitals")
  const typescript: Linter.Config[] = load("eslint-config-next/typescript")
  return { web, typescript, javascript: [] }
}

function standalonePresets() {
  const js: { configs: { recommended: Linter.Config } } = load("@eslint/js")
  return {
    web: [next["core-web-vitals"]],
    typescript: [js.configs.recommended, ...tseslint.configs.recommended],
    javascript: [
      {
        name: "application/javascript",
        files: ["**/*.{js,jsx,cjs,mjs}"],
        extends: [js.configs.recommended],
        languageOptions: { parserOptions: { ecmaFeatures: { jsx: true } } },
      },
    ],
  }
}

export default function application({
  rootDirectory,
  webSource,
  allowedStylesheet,
}: ApplicationOptions) {
  const workspace = webSource === "apps/web"
  const prefix = workspace ? "apps/web/" : ""
  const components = webSource === "app" ? "{app,components}" : webSource
  const presets = ESLint.version.startsWith("9.")
    ? nextPresets()
    : standalonePresets()
  return defineConfig(
    gitignore({ cwd: rootDirectory, root: true }),
    globalIgnores(
      [".next/**", "out/**", "build/**", "next-env.d.ts"].map(
        (path) => prefix + path,
      ),
    ),
    {
      name: "application/directives",
      linterOptions: {
        reportUnusedDisableDirectives: "error",
        reportUnusedInlineConfigs: "error",
      },
    },
    presets.javascript,
    {
      name: "application/metro",
      files: ["apps/mobile/metro.config.js"],
      languageOptions: {
        sourceType: "commonjs",
        globals: { __dirname: "readonly" },
      },
    },
    {
      name: "application/web",
      files: [prefix + webFiles],
      extends: presets.web,
      settings: { next: { rootDir: resolve(rootDirectory, prefix) } },
    },
    {
      name: "application/typescript",
      files: ["**/*.{ts,tsx,mts,cts}"],
      extends: presets.typescript,
      rules: {
        "@typescript-eslint/no-unused-vars": ["error", unused],
        "prefer-const": ["error", { ignoreReadBeforeAssign: true }],
      },
    },
    webComponentStyling({
      name: "application/web-component-styling",
      files: [`${components}/**/*.{js,jsx,ts,tsx}`],
      allowedStylesheet,
    }),
    prettier,
  )
}
