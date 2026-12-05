import type { test } from "@playwright/test"
import {
  previewIdentityFromEnvironment,
  type PreviewIdentityResolver,
} from "./previewIdentity"

type PreviewWorkerFixtures = {
  resolvePreviewIdentity: PreviewIdentityResolver | null
}

export default function createPreviewTest(
  base: typeof test,
  { minimumValidityMs = 0 }: Readonly<{ minimumValidityMs?: number }> = {},
): typeof test {
  if (!Number.isFinite(minimumValidityMs) || minimumValidityMs < 0)
    throw new Error(
      "Preview identity validity reserve must be finite and nonnegative",
    )

  return base.extend<Record<never, never>, PreviewWorkerFixtures>({
    resolvePreviewIdentity: [
      async ({}, provide, workerInfo) => {
        if (process.env.PLAYWRIGHT_VERCEL_TRUSTED_OIDC !== "true") {
          await provide(null)
          return
        }
        const trace = workerInfo.project.use.trace
        if (
          trace !== "off" &&
          (typeof trace !== "object" || trace.mode !== "off")
        )
          throw new Error(
            "Protected-preview tests require trace recording to be off",
          )
        await provide(previewIdentityFromEnvironment())
      },
      { scope: "worker" },
    ],
    extraHTTPHeaders: async (
      { baseURL, extraHTTPHeaders, resolvePreviewIdentity },
      provide,
      testInfo,
    ) => {
      const deployment = URL.parse(baseURL ?? "")
      const isVercelDeployment =
        deployment?.protocol === "https:" &&
        deployment.hostname.endsWith(".vercel.app")
      const previewHeaders = {
        ...extraHTTPHeaders,
        "x-vercel-skip-toolbar": "1",
      }
      if (resolvePreviewIdentity === null) {
        const preview = URL.parse(process.env.PLAYWRIGHT_TEST_BASE_URL ?? "")
        await provide(
          isVercelDeployment && deployment.origin === preview?.origin
            ? previewHeaders
            : extraHTTPHeaders,
        )
        return
      }
      if (!isVercelDeployment)
        throw new Error(
          "Protected-preview identity requires an HTTPS Vercel deployment",
        )
      if (testInfo.timeout <= 0)
        throw new Error(
          "Protected-preview tests require a finite positive timeout",
        )

      const identity = await resolvePreviewIdentity(
        Math.max(testInfo.timeout, minimumValidityMs),
      )
      if (identity.wasRenewed)
        testInfo.annotations.push({
          type: "preview-identity-renewed",
          description: `Valid until ${new Date(identity.expiresAt).toISOString()}`,
        })
      await provide({
        ...previewHeaders,
        "x-vercel-trusted-oidc-idp-token": identity.token,
      })
    },
  })
}
