import { createJiti } from "jiti"

const { default: runSharedPreview } = createJiti(import.meta.url)(
  "./runSharedPreview.ts",
)

export default runSharedPreview
