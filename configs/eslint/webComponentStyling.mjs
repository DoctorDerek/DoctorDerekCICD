import { createJiti } from "jiti"

const { default: webComponentStyling } = createJiti(import.meta.url)(
  "./webComponentStyling.ts",
)

export default webComponentStyling
