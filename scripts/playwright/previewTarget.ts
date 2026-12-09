export const TOOLBAR_SKIP_HEADERS = { "x-vercel-skip-toolbar": "1" } as const

export function isVercelPreview(deployment: URL | null) {
  return (
    deployment !== null &&
    deployment.protocol === "https:" &&
    deployment.hostname.endsWith(".vercel.app") &&
    !deployment.port &&
    deployment.href === deployment.origin + "/"
  )
}

export function isAutomatedPreview(
  base: URL | null,
  workflowBase: URL | null,
  sharedDeployment: URL | null,
) {
  if (!workflowBase || base?.origin !== workflowBase.origin) return false
  return (
    isVercelPreview(workflowBase) ||
    (workflowBase.protocol === "http:" &&
      workflowBase.hostname === "127.0.0.1" &&
      workflowBase.port !== "" &&
      workflowBase.href === workflowBase.origin + "/" &&
      isVercelPreview(sharedDeployment))
  )
}
