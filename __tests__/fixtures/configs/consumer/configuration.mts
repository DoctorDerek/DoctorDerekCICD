import assert from "node:assert/strict"
import format from "doctorderek-cicd/prettier/application"
import lint from "doctorderek-cicd/eslint/application"
import styling from "doctorderek-cicd/eslint/web-component-styling"
import unused from "doctorderek-cicd/eslint/typescript-unused-variables.json" with { type: "json" }
import bundler from "doctorderek-cicd/tsconfig/bundler.json" with { type: "json" }
import application from "doctorderek-cicd/tsconfig/application.json" with { type: "json" }
import strict from "doctorderek-cicd/tsconfig/strict.json" with { type: "json" }

const config = format({ workspaceScope: "@workspace" })
const rules = lint({
  rootDirectory: import.meta.dirname,
  webSource: "src",
  allowedStylesheet: "@/app/globals.css",
})
const web = styling({
  name: "example/web-component-styling",
  files: ["src/**/*.tsx"],
  allowedStylesheet: "@/app/globals.css",
})

assert.equal(config.semi, false)
assert.ok(rules.length)
assert.equal(web.rules["no-restricted-syntax"][0], "error")
assert.equal(unused.argsIgnorePattern, "^_")
assert.equal(bundler.compilerOptions.noEmit, true)
assert.equal(application.compilerOptions.isolatedModules, true)
assert.equal(strict.compilerOptions.exactOptionalPropertyTypes, true)
