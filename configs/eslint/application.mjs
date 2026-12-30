import { createJiti } from "jiti"

const { default: application } = createJiti(import.meta.url)("./application.ts")

export default application
