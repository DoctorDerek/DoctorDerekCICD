import format from "doctorderek-cicd/prettier/application"
import lint from "doctorderek-cicd/eslint/application"

format({ sortCx: "yes" })
format({ workspaceImports: "^@workspace/" })
format({ workspaceScope: "workspace" })
lint({
  rootDirectory: import.meta.dirname,
  webSource: "apps/mobile",
  allowedStylesheet: "./module.scss",
})
