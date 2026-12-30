import type { Linter } from "eslint"

type WebComponentStylingOptions = {
  name: `${string}/web-component-styling`
  files: string[]
  allowedStylesheet: `${"./" | "@/"}${string}.css`
}

export default function webComponentStyling({
  name,
  files,
  allowedStylesheet,
}: WebComponentStylingOptions) {
  const invalidPattern = files.some(
    (pattern) => !pattern.trim() || pattern.trimStart().startsWith("!"),
  )
  if (!files.length || invalidPattern) {
    throw new TypeError("Provide positive file patterns for web components.")
  }
  if (!/^(?:\.|@)\/[\w./-]+\.css$/.test(allowedStylesheet)) {
    throw new TypeError("Provide one literal stylesheet import.")
  }

  return {
    name,
    files,
    ignores: ["**/*.test.*", "**/*.spec.*", "**/generated/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@mui/*",
                "@emotion/*",
                "styled-components",
                "styled-components/*",
              ],
              message:
                "Use the project’s Tailwind utilities for component styling.",
            },
            {
              group: ["*.css", "**/*.css", `!${allowedStylesheet}`],
              message:
                "Import the shared Tailwind entry point and style components with utilities.",
            },
          ],
        },
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: [
            "",
            ":matches(TSAsExpression, TSSatisfiesExpression, ConditionalExpression, LogicalExpression) > ",
          ]
            .map(
              (wrapper) =>
                `JSXOpeningElement[name.type='JSXIdentifier'][name.name=/^[a-z]/] > JSXAttribute[name.name='style'] > JSXExpressionContainer > ${wrapper}ObjectExpression > Property[computed=false]:matches([key.type='Identifier'], [key.type='Literal'][key.value!=/^--/])`,
            )
            .join(", "),
          message:
            "Express DOM appearance with Tailwind utilities. Pass runtime data through CSS custom properties.",
        },
      ],
    },
  } satisfies Linter.Config
}
