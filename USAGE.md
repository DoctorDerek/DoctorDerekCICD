# Using DoctorDerekCICD

This is the configuration and maintenance reference for the shared workflows and Git package. See the [README](README.md) for the project overview.

## Source revisions

The shared implementation was merged in [DoctorDerekCICD PR #2](https://github.com/DoctorDerek/DoctorDerekCICD/pull/2), followed by the [DoctorDerek.com pilot integration](https://github.com/DoctorDerek/DoctorDerek.com/pull/215).

| Source                                                                                                      | Commit                                     |
| ----------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| Original implementation, [DoctorDerek.com PR #213](https://github.com/DoctorDerek/DoctorDerek.com/pull/213) | `e679c7c31a7c74513f3b4ee3c21a7ba4029b3bf6` |
| Shared helper source                                                                                        | `f6ccad1da06de4dd8492cbf4b7e4a32e97737b57` |
| Reusable workflows                                                                                          | `93e29ba0fcf1d35d8ff0040002816c36d763d966` |
| Reviewed caller examples                                                                                    | `dbf880ada33888464713046132f2616879ea7925` |
| Shared Playwright runner contract                                                                           | `0bcbfc0a2e2a8f210e3d445a92615f5701591f17` |
| Shared Playwright identity renewal and fixture dependency                                                   | `c6f1ae0f8f8f20f28475890b0eb85de581e0cb1a` |
| Shared TypeScript lint coverage helper                                                                      | `a0f8ec00163df9c276c5bf75d4801fa8b2ed82b9` |
| Quality workflow with TypeScript lint coverage                                                              | `28018031ea1409487e9919b0c62dd58602a3e649` |
| Lighthouse workflow with unaffected project detection                                                       | `aaad95bfc58b4af8b6477cff726153e8e885f857` |
| XState and Lighthouse reporting source                                                                      | `b91126190a155e5381b8b62d40ace19a24adee80` |
| Quality and Lighthouse workflows with Node 26 reporting                                                     | `76f73f0638b745eaad6ab23dc04dc626939ee02f` |
| Reporting examples for [Next.js](examples/nextjs) and [Next.js + Expo](examples/nextjs-expo)                | `042f21f8a92c635cae72df438f612d4c2662cbb3` |

The first four commits record the initial integration. The Playwright contract below replaces that revision's full-command input; the current Playwright examples pin the implementation of the new contract. The quality examples include the TypeScript lint coverage guard. Existing consumers stay on their selected immutable revision until they explicitly adopt a reviewed update. The workflows pin their shared helper checkout; consumers do not need a separate helper-version input. Retain the full workflow SHA in each caller.

## Shared configuration

Pin the `doctorderek-cicd` development dependency to a reviewed full Git commit that contains the entries below. The package manifest defines supported ranges and its lockfile records the provider's tested resolutions. Each application owns its lockfile, Node and pnpm bootstrap, TypeScript compiler, Prettier 3 and ESLint 9 or 10 hosts, Playwright peer, and framework integrations. Keep reusable workflow and internal helper checkout pins independent.

### TypeScript

- `doctorderek-cicd/tsconfig/bundler.json` supplies strict, no-emit ESNext settings with bundler resolution, interop, JSON imports, and skipped library checks.
- `doctorderek-cicd/tsconfig/application.json` extends that base with isolated modules.
- `doctorderek-cicd/tsconfig/strict.json` adds only `exactOptionalPropertyTypes`. Apply it after a strict base when the project is ready. Preserve existing stricter checks.

For a root that already checks exact optional properties, use this order in `tsconfig.json`.

```json
{
  "extends": [
    "doctorderek-cicd/tsconfig/application.json",
    "doctorderek-cicd/tsconfig/strict.json"
  ]
}
```

Keep aliases, file selection, generated types, framework inheritance and build outputs local. Check Expo projects and emitting package builds separately before changing their bases.

The six configuration entries support exact optional properties and unchecked index access checks. The existing Playwright exports expose TypeScript source. Compiling those helpers in the same program can surface existing optional-property and indexed-access diagnostics. Check the caller's actual inputs and resolve any conflicts separately. Preserve the caller's strictness.

### Prettier

Use the default export in the application's Prettier configuration. The monorepo example groups workspace imports before `@/` and relative imports and sorts Tailwind utilities in `cx`.

```ts
import createPrettierConfig from "doctorderek-cicd/prettier/application"

export default createPrettierConfig({
  sortCx: true,
  workspaceImportGroup: "^@mapachess/(.*)$",
})
```

For the standalone site use `createPrettierConfig({ sortCx: true })`. Use `createPrettierConfig()` for ordinary alias ordering without `cx` sorting. The provider owns the named import sorter and loads the Tailwind plugin last. Preserve that order and identity. A repeatable second pass can still leave imports unsorted.

The preset exposes the sorter's Babel, Babel TypeScript, Flow, TypeScript and Vue parsers. Exposing its optional Ember and Oxc getters would make the Prettier CLI load those dependencies while serializing configuration, even for ordinary TSX files.

### ESLint

Insert the styling block where the local restrictions ran in the flat config. Keep the diagnostic name, positive file patterns and single permitted CSS import specific to that project.

```ts
import webComponentStyling from "doctorderek-cicd/eslint/web-component-styling"

const styling = webComponentStyling({
  name: "doctorderek/web-component-styling",
  files: ["{app,components}/**/*.{js,jsx,ts,tsx}"],
  allowedStylesheet: "@/styles/globals.css",
})
```

The games use `apps/web/**/*.{js,jsx,ts,tsx}` with `./globals.css` in Mapachess and `@/app/globals.css` in Values. The block excludes tests, specs and generated files. Keep local ignores, parser, plugin, Next.js settings, severity, warning behavior and narrowly scoped exceptions in their existing order.

The games can import `doctorderek-cicd/eslint/typescript-unused-variables.json` with `with { type: "json" }` and pass the object as the options for `@typescript-eslint/no-unused-vars`. The caller activates the rule.

### Adoption and rollback

1. Capture the previous pin, manifest, lockfile, local configs and effective behavior. Update the package pin and lockfile together. Keep existing direct dependencies while switching each config in its own commit.
2. Compare `tsc --showConfig` and `tsc --listFilesOnly` after normal type generation, along with diagnostics and emitted files. Compare active ESLint rule identities and options on real file paths. Exercise allowed and rejected styles, stylesheet exceptions and unused arguments.
3. Compare formatter output from the CLI and editor at root and nested paths with deliberately unordered imports and classes. Check side effects, aliases, workspace order, `cx` and a second pass. Isolate differences in plugin versions before accepting output changes.
4. Remove only direct dependencies with no remaining runtime or type imports, updating the lockfile in the same commit. Repeat the checks after a clean `pnpm install --frozen-lockfile` outside other dependency trees. Verify both existing Preview entries and all six new entries by package name. Check the standalone site and the monorepo independently before wider adoption.
5. If a check fails, restore the previous manifest, lockfile and local configuration together. Repeat the frozen install and compare with the captured baseline. A provider test run alone cannot establish application parity.

## Adopt the existing callers

Use the [Next.js examples](examples/nextjs/) or [Next.js + Expo examples](examples/nextjs-expo/) from the reviewed revision being adopted. Each caller pins its workflow implementation. Copy the applicable files into the application repository's `.github/workflows/`:

- `eslint-vitest-xstate.yml`: application linting, types, tests, coverage, and XState PR visualization.
- `playwright.yml`: browser tests after a successful matching Preview deployment.
- `lighthouse.yml`: Production measurements after a push to `main`, with manual dispatch available.

The solo example contains DoctorDerek.com values; the monorepo example contains Mapachess values. Substitute the application’s verified commands, paths, and production URL. Keep its product tests, configuration, compatible dependencies, and coverage thresholds unchanged.

### Inputs

| Input                       | Source of truth                                                                                   | Default                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| `application-directory`     | Working directory for application test/typecheck commands                                         | `.`                                                          |
| `node-version-file`         | Existing Node version file, workspace-relative                                                    | `.node-version`                                              |
| `typecheck-command`         | Existing complete web/shared/native typecheck command                                             | Required                                                     |
| `vitest-command`            | Existing application coverage command, retaining failure-time coverage                            | `pnpm exec vitest run --coverage --coverage.reportOnFailure` |
| `coverage-files`            | Actual LCOV files, comma-separated for multiple contributors                                      | `coverage/lcov.info`                                         |
| `coverage-artifact-paths`   | Actual coverage directories, newline-separated                                                    | `coverage/`                                                  |
| `native-command`            | Existing native-renderer Jest coverage command                                                    | Empty; native job skipped                                    |
| `native-coverage-files`     | Existing native LCOV path                                                                         | `coverage/native/lcov.info`                                  |
| `prepare-command`           | Optional application preparation before shared browser-test execution                             | Empty; preparation skipped                                   |
| `job-timeout-minutes`       | Complete Playwright job ceiling, positive integer at most 360                                     | `75`                                                         |
| `suite-timeout-minutes`     | Playwright suite ceiling, positive integer smaller than the job ceiling                           | `60`                                                         |
| `report-paths`              | HTML report and test-results directories, newline-separated                                       | `playwright-report/` and `test-results/`                     |
| `trusted-oidc`              | Existing working Vercel Trusted Sources configuration                                             | `false`                                                      |
| `shared-preview-smoke-grep` | Playwright title expression for the direct smoke when sharing finished Preview files within a job | Empty uses the existing direct suite                         |
| `production-url`            | Canonical public Production URL                                                                   | Required                                                     |

The quality workflow accepts the explicit optional `CODECOV_TOKEN` secret. Do not use `secrets: inherit`. Preserve the caller examples’ triggers, concurrency, and permissions: quality includes artifact access and PR comments; Preview includes OIDC permissions; Lighthouse includes deployment access and Pages publication. Do not change account settings during adoption.

The supported callers install from a repository-root pnpm workspace. `application-directory` changes run-step working directories, not the root package manifest used by setup. Node-version and artifact paths remain workspace-relative. Stop if an application cannot fit these inputs rather than inventing a different setup.

### Clean-checkout typecheck ownership

`typecheck-command` must work after a checkout and frozen dependency installation, before any development server or application build. The shared workflow executes this command; it does not discover frameworks or generate application declarations itself.

Next.js owns `next-env.d.ts`, including its image-module declarations, and generated route types. These ignored files can exist locally while being absent in CI. On supported Next.js versions, run `next typegen` before the web application's existing TypeScript command. Keep this prerequisite in the application's `typecheck` script where one exists, so local and CI execution agree. Preserve its compiler project, flags, and workspace ownership. See the [Next.js typegen contract](https://nextjs.org/docs/app/api-reference/cli/next#next-typegen-options); the command requires Next.js 15.5 or later, so verify the consumer's locked version before adoption.

The [Next.js + Expo caller](examples/nextjs-expo/eslint-vitest-xstate.yml) delegates to Mapachess's existing root `pnpm typecheck`, which runs `turbo run typecheck`. Its Next.js app must merge this entry into `apps/web/package.json`'s existing `scripts`, not replace the manifest:

```json
{
  "typecheck": "next typegen && tsc --project tsconfig.json"
}
```

That app inherits `noEmit: true` from its root TypeScript configuration. Preserve native and shared packages' own TypeScript commands; they do not need Next.js generation. Do not prepend a second `next typegen` in the workflow when the app already owns it. A root aggregator is sufficient only when it reaches every intended package and its Next.js app performs this preparation. Do not introduce Turbo where the repository uses explicit package commands instead.

The [solo caller](examples/nextjs/eslint-vitest-xstate.yml) and WAYVM command below already perform type generation explicitly before checking the web app. These are conforming; do not create migration PRs merely to relocate working commands. For a new consumer, prefer a complete app-owned script and have CI call that script.

Before publishing a typecheck adoption or repair, verify behavior in an isolated copy of the tracked source, without `next-env.d.ts`, `.next` output, or TypeScript build-info caches. Preserve the working checkout and use the consumer's actual locked toolchain:

1. Confirm that the full consumer command succeeds without a prior build. In a monorepo, verify the intended web, native, and shared checks actually execute; a cached Turbo result is not a cold execution.
2. Repeat the command to verify generated files do not break subsequent execution.
3. For a reproduced missing-declaration failure, retain the before/after evidence. Confirm a disposable genuine TypeScript error still fails, then remove the probe. Do not replace this behavior check with workflow-text matching or a new permanent test framework.

`next typegen` loads the application's Next.js configuration in the production build phase. Its existing configuration dependencies must be available; generation does not authorize new secrets, decryption, a full build, or deployment. Keep generated declarations ignored. Do not hand-write permissive image declarations, weaken TypeScript, run Next.js across native/shared packages, or install Next.js in this shared repository to mask an incomplete consumer command. Local isolated verification is not hosted execution; inspect the consumer's next ordinary clean-checkout CI run before claiming hosted success.

### Initial repository adaptation notes

These notes record the extraction’s inspected layouts, not current adoption status. Recheck repository-owned values before using them.

| Repository                     | Adaptation                                                                                                                                              |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DoctorDerek.com                | Complete `examples/nextjs` values                                                                                                                       |
| doctorderek-portfolio-crm      | Its Production URL; verify current root LCOV                                                                                                            |
| doctorderek-portfolio-calendar | `coverage-files: coverage/vitest/lcov.info`; verify artifact directory and Production URL                                                               |
| doctorderek-portfolio-pokedex  | `coverage-files: coverage/vitest/lcov.info`; verify artifact directory and Production URL                                                               |
| doctorderek-portfolio-weather  | `coverage-files: coverage/vitest/lcov.info`; verify artifact directory and Production URL                                                               |
| mapachess-expo                 | `examples/nextjs-expo`; nine Vitest LCOV contributors plus a separate native command                                                                    |
| what-are-your-values-mapache   | Root Vitest rather than Turbo aggregation; native command `pnpm --filter @game/mobile test:coverage`; its Production URL and complete typecheck command |

WAYVM’s typecheck command recorded during extraction:

```sh
pnpm --filter @game/web exec next typegen && pnpm exec tsc -p apps/web/tsconfig.json --noEmit --incremental false && pnpm exec tsc -p apps/mobile/tsconfig.json --noEmit --incremental false && pnpm exec tsc -p packages/data/tsconfig.json --noEmit --incremental false && pnpm exec tsc -p packages/machines/tsconfig.json --noEmit --incremental false && pnpm exec tsc -p packages/utils/tsconfig.json --noEmit --incremental false
```

Enable native testing only where native tests exist. Do not force Turbo aggregation into a root-Vitest project, copy Expo dependencies into a solo project, or describe partial package coverage as a complete aggregate.

## Behavior and failure handling

### Quality and XState

ESLint findings are advisory. Setup failures, inability to run tooling, TypeScript errors, and test failures remain blocking. After a test command runs, an uncancelled job attempts to retain its coverage and upload the configured reports to Codecov. Coverage from a failed run may be partial. Check the revision and flag in Codecov to confirm receipt.

Omitting `native-command` skips the native job. In an uncancelled native job, the Actions run summary explains when setup prevents the command from running, the command fails, or GitHub returns no artifact link. A failed command can still produce a downloadable report. If no file matches `native-coverage-files`, the artifact step warns.

XState compares the PR head with its merge base to report changes in the application’s state-machine topology. Analysis and comment publication are advisory. The workflow updates its existing XState comment or creates one when needed.

If the report is missing or rejected, the comment links to the run and gives the analysis step’s outcome when available. If the workflow cannot confirm publication, the Actions run summary points to the artifact name. The PR may still show a waiting message or an earlier result.

#### TypeScript lint configuration coverage

The quality workflow verifies the consumer's effective ESLint configuration before reporting lint success. Parsing TypeScript is not the same as enabling TypeScript rules: a framework preset can parse `.ts` and `.tsx` successfully without applying `typescript-eslint` rules. The application still owns its ESLint configuration, framework scopes, dependencies, and `pnpm lint` command. This check does not install a shared preset or replace that command.

The helper inventories Git-tracked `.ts`, `.tsx`, `.mts`, and `.cts` paths inside `application-directory`, resolves the application's installed ESLint, and checks each path's effective configuration. Missing file matching or zero enabled TypeScript-plugin rules is a blocking tooling failure. Both warning and error severities count as active rules; individual disabled rules remain disabled. The guard recognizes the standard plugin namespace and aliases identified by the TypeScript plugin's metadata. Ordinary lint findings remain advisory under the existing policy.

ESLint does not return an effective configuration for either ignored or unmatched paths. To distinguish them, a second inspector adds only a TypeScript file selector, without adding or changing any rules. A path that remains ignored is explicitly excluded by the configuration; an unmatched source path becomes eligible and is reported as a coverage gap. Explicitly ignored paths are counted in the summary. Untracked private files and decrypted assets are not inventoried. JavaScript-only applications do not acquire a TypeScript requirement.

Keep deliberate exceptions in named ESLint configuration entries, at rule level. Prefer a supported rule option when it expresses the intended behavior; otherwise scope the rule override to the relevant files. Do not add inline disables to retained source code or exclude an entire source tree to silence one rule. Reserve file-level ignores for generated output, dependencies, private artifacts, or other genuinely non-owned inputs. Preserve platform ownership: Next.js/browser rules belong to the web app, not automatically to native or portable packages.

The guard checks configuration coverage, not every possible lint policy. It does not prove that an arbitrary package script actually invokes ESLint on every eligible path, that type-aware linting is enabled, or that the code is bug-free. During adoption, inspect the lint script separately: `eslint src` can omit root configuration and end-to-end tests even when those paths have valid configurations. Keep behavior-focused application config tests where they protect intentional rule options and framework boundaries.

The workflow checks out an immutable helper revision, moves that checkout outside the application into the runner's temporary directory, and runs it using the application's Node runtime and installed ESLint. There is no second dependency installation. The preflight outcome is independent of `pnpm lint`; a coverage failure remains blocking even if the ordinary lint command succeeds. Existing typechecks, tests, coverage uploads, and PR-comment owners remain in place.

The quality revision pinned by the examples distinguishes a skipped check, an unavailable measurement, and measured file gaps in the PR comment. For measured gaps, the comment gives the number of tracked files without active TypeScript lint rules. The linked lint job shows the diagnostic details, including affected paths and reasons when available.

For a local pilot, run from the consumer's working directory with Node 24.2 or later and its frozen dependencies installed:

```sh
node /path/to/DoctorDerekCICD/scripts/lint/checkTypeScriptLintCoverage.ts
```

The helper uses native Node TypeScript stripping and [the Node entry-point check](https://nodejs.org/api/esm.html#importmetamain); it has no runtime dependency on the shared repository's ESLint or TypeScript installation. Configuration loading still follows the consumer's own ESLint requirements, including `jiti` where its config needs it. See the [ESLint Node API](https://eslint.org/docs/latest/integrate/nodejs-api), [rule configuration](https://eslint.org/docs/latest/use/configure/rules), and [typescript-eslint presets](https://typescript-eslint.io/users/configs/).

### Preview Playwright

The browser job runs on a successful Vercel Preview for the current head of an open PR. When the deployment arrives first, the resolver records a skip. The example callers check for that deployment when a same-repository PR opens, reopens, or changes head. If its original browser job skipped, recovery requests another attempt of the original resolver and its dependent browser job. The resolver checks the open PR head again before browser setup. Setup and test errors fail the browser job, and available reports are retained.

Adopt the complete Playwright caller, including its deployment run title, per-commit queue and job permissions. Recovery can identify deployment runs created with that title. The queue gives overlapping PR and deployment events a turn on the same commit. The recovery job reads GitHub metadata and uses `actions: write` to request the retry. The deployment job owns checkout, Preview identity and browser execution. An already attempted suite retains its result. GitHub permits reruns for 30 days after the original run. A skipped run outside that window needs a fresh Preview. [GitHub workflow reruns](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/re-run-workflows-and-jobs)

After frozen dependency installation and browser setup, an optional `prepare-command` runs in `application-directory` with Bash error and pipeline failure handling. It is for application preparation, such as compiling imported workspace packages, and must not start the test suite. A preparation failure prevents the test step from running. Omit preparation where the tests already import executable source.

The shared workflow runs `pnpm exec playwright test` with line and HTML reporters. It retains per-test console progress and produces an HTML report without starting a report server. Browser projects, test discovery, retries, assertions, and per-test timeouts remain in the application's Playwright configuration. Shared reporting and the suite deadline are supplied by the workflow rather than duplicated in each application.

The default complete-job ceiling is 75 minutes; the Playwright suite ceiling is 60 minutes. Both are shared inputs, in positive integer minutes, with the suite shorter than the job. The fifteen-minute difference allows for setup, preparation, and report handling; it does not guarantee report upload if setup consumes the allowance or GitHub terminates the job. A suite timeout remains a failure and can produce a report before the outer job ceiling. Increasing a ceiling is not evidence that a stalled test has been fixed. See [Playwright suite timeouts](https://playwright.dev/docs/test-timeouts#global-timeout) and [reporters](https://playwright.dev/docs/test-reporters).

Use the shared fixture for public and protected Preview tests. Set the application's Playwright `baseURL` from `PLAYWRIGHT_TEST_BASE_URL`, the deployment URL validated by the workflow. The fixture preserves application headers and sends `x-vercel-skip-toolbar: 1` on automated Preview requests so taps and keyboard input reach the product. Human reviewers can open the same URL with their usual toolbar. [Vercel toolbar settings for automation](https://vercel.com/docs/vercel-toolbar/managing-toolbar#disable-toolbar-for-automation)

Use `trusted-oidc: false` for public Previews. For an existing OIDC-protected Preview, use `trusted-oidc: true`. The fixture requests and renews the GitHub identity as needed. Protected runs force `--trace=off`. Public and local runs retain their configured trace behavior.

#### Shared Preview files

To opt in, pin the workflow and the consumer’s `doctorderek-cicd` dependency to the same reviewed revision. Set `shared-preview-smoke-grep` to a small existing Playwright title that exercises the deployment directly. The complete suite then runs against one loopback origin serving that deployment’s finished files. Both phases share the job’s suite time budget, and either can fail the job. Cancelling the smoke stops the job before the full suite starts.

The broad suite receives an uncredentialed local `PLAYWRIGHT_TEST_BASE_URL`. Its `PLAYWRIGHT_PREVIEW_DEPLOYMENT_URL` identifies the Preview whose build-time behavior it is exercising. Browser contexts stay independent. Files with a fresh, explicitly shared response can be reused across workers. Private responses, ranges, revalidation and redirects reach Preview. The browser’s own HTTP cache and service worker continue to run normally.

The fixture also sends the public toolbar-suppression header from the browser when its base URL matches the runner’s loopback origin and the runner identifies the upstream Preview. This covers feedback scripts loaded from a second origin. Individual games can use the shared fixture directly. Ordinary local development and human Preview sessions keep their own toolbar settings.

##### Reading the Playwright PR comment

The existing Playwright comment shows SMARTCDN traffic for this run’s broad suite. Direct smoke traffic is outside these counts. Direct-only workflows keep their usual test summary.

Read the Playwright result first. When a shared run reports flaky tests, the comment distinguishes first-attempt passes from tests that passed on retry. A test that needed two retries counts once. A failed or incomplete run keeps its failure status even when other tests recovered. Only the existing Playwright exit result controls the gate.

- **Runner requests** includes every request the local server received. **Reused** includes requests that joined an acquisition or read a retained file. Divide the second count by the first to get the **Reuse rate**.
- **Upstream attempts** measures how often the runner tried to reach Preview. Only the provider can confirm billed traffic.
- A pack notice appears when the same pack was requested more than once and every request went upstream as a GET.
- **Delivery errors** warrant investigation. The warning breaks out acquisition errors and upstream timeouts, grouping other errors by reason in the expandable table. Multiple deliveries can fail during one acquisition.
- **Early client closures** count only `client-closed`. A browser can leave a page while a response is still in flight. Check for an unexpected cancellation if a test also missed content. The closure alone does not establish the cause.

For example, 30 acquisition errors, four upstream timeouts and 19 early client closures give 34 transport errors and 19 informational closures. The JSON retains all 53 interruptions in `failures`. Test counts come from Playwright. The runner cannot attribute an aggregate delivery count to particular tests.

Expand **Delivery by file class** to see cache decisions and failure reasons. **View this run** opens the matching Actions attempt. An observed empty run has no percentage. Unavailable measurements mean the workflow lacked usable data for the deployment and revision. The report adds no historical comparison or traffic threshold. Playwright still determines the test result.

The HTML report includes `shared-preview-traffic.json` with deployment identity, observation windows and upstream attempts. Each static target is identified by the SHA-256 of its request path and query. Compare the direct smoke and broad-suite windows with provider request counts to include any requests that reached the deployment outside the local source.

The Actions summary shows the same file classes as the comment. The JSON report breaks down the counts by hashed target. Each accepted request contributes one entry to `decisions`. A failed delivery also contributes one entry to `failureReasons`. The two sums equal that row’s `requests` and `failures` respectively. A file can be reused successfully at the cache and still fail on its way to the browser.

For errors before upstream response headers, check `upstreamErrorSamples` in the JSON artifact. It keeps the first 64 such observations per run, excluding shutdown and interrupted client uploads. Each records UTC time, elapsed milliseconds, file class, method, fetch destination, error code, socket reuse and whether the downstream response had already closed. Unrecognized methods, destinations and codes become `other`. No URLs, raw header values, exception messages or credentials are included in the sample. The sample limit leaves the counters intact. Compare times with the Playwright report to investigate a suspect interval. A reset on a reused socket warrants checking connection lifetime before drawing conclusions about the cause.

| Example decision                                     | What happened                                                                                                                                  |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `stored`, `joined`, `hit`                            | The runner acquired a complete file, reused the exact acquisition it waited for, or read a retained match. The last two count toward `reused`. |
| `range`, `cookie`, `request-cache-control`           | The request itself bypassed sharing. Only the first applicable reason is counted.                                                              |
| `no-shared-directive`, `missing-type`, `unsafe-vary` | The response did not meet a sharing prerequisite. Inspect the serving policy for that asset.                                                   |
| `zero-freshness`, `expired`                          | The cache policy calculated no usable lifetime, or a positive lifetime had already elapsed at acquisition.                                     |
| `unshared-after-wait`                                | The pending response could not be shared. The waiting request fetched independently without evaluating that second response for storage.       |
| `acquisition-failed`                                 | A cache lookup or acquisition failed before a decision was available. See the failure breakdown.                                               |

For example, if two tests wait on one truncated upstream body, both requests can report `upstream-read` failures for one upstream GET. A later test can retry. `client-closed` means the downstream response closed before it finished. `during-shutdown` indicates the runner was stopping when it observed the error. These categories describe observations. They cannot establish why a browser disconnected or how many requests the provider billed.

The diagnostics use fixed labels and counts. They omit raw targets, header values, credentials, exception text and file contents. They add no probes, retries or changes to cache eligibility. Keep private responses, explicit revalidation and byte ranges on the live path.

#### Canonical protected-preview identity lifecycle

Automatic renewal is shared CI behavior, not a new account-setup decision. Do not ask for a bypass secret or a Vercel protection change to repair an expired existing GitHub identity. This implementation promotes WAYVM's existing expiry-aware fixture into one shared owner. A once-per-suite token is insufficient for a suite that can outlive it.

The existing private `doctorderek-cicd` package exports `doctorderek-cicd/playwright`. Add this repository as a dev-only Git dependency pinned to a reviewed full commit SHA and commit the resolved pnpm lockfile. There is no registry publication, install/build hook, background service or separate test command. The export uses the existing jiti runtime; the caller supplies its own Playwright `test` object, avoiding a second runner instance.

Create the application's fixture entry and import its `test` in every spec that runs against a Preview. Continue importing `expect` and Playwright types normally.

```ts
import { test as base } from "@playwright/test"
import createPreviewTest from "doctorderek-cicd/playwright"

export const test = createPreviewTest(base, { minimumValidityMs: 90_000 })
```

The reserve above matches Mapachess's existing longest individual test. Verify it for each consumer. Prefer declaring longer test timeouts before fixtures initialize; when tests extend their timeout inside the body, the reserve must cover that longer duration. This reserve does not increase any test timeout. Unbounded tests or tests longer than a newly issued identity's validity fail explicitly rather than running with stale authentication.

Each worker caches its identity. Before creating a test's browser or API context, the fixture requires enough remaining validity for the greater of its current timeout and the reserve, plus a 30-second clock-skew allowance. It reads the issuer's actual `exp`, not an assumed token lifetime. It uses `ACTIONS_ID_TOKEN_REQUEST_URL` and `ACTIONS_ID_TOKEN_REQUEST_TOKEN` already supplied by GitHub with `id-token: write`; no application secret is introduced. Requests have a bounded timeout, reject redirects and sanitize errors. New tokens are masked before use; report annotations contain only expiry timestamps. Protected traces must be off. The fixture accepts only HTTPS `.vercel.app` preview targets; local/unprotected tests make no identity request and retain existing headers.

Remove static `PLAYWRIGHT_VERCEL_TRUSTED_OIDC_TOKEN` headers from consumer configuration when adopting this workflow revision. That one-shot token output is no longer provided. The workflow pin and fixture dependency pin are explicit review boundaries; changing shared main does not silently migrate applications. Keep application tests, browser projects, timeout policy, data, and Vercel settings unchanged. See [GitHub's OIDC request contract](https://docs.github.com/en/actions/reference/security/oidc) and [Playwright fixture ownership](https://playwright.dev/docs/test-fixtures).

Mapachess is the initial integration pilot. WAYVM already has working renewal and should replace its local resolver/fixture with this owner on reviewed adoption, not maintain a fork or undergo new credential setup. Verify other consumers before selective adoption; do not modify unrelated projects automatically.

#### Migrate a full-command caller

The new workflow revision removes `playwright-command`. Update the pinned SHA and its inputs together; older pinned consumers continue using their old contract until explicitly migrated.

For Mapachess, replace its build-and-test command with:

```yaml
with:
  trusted-oidc: true
  prepare-command: pnpm --filter @mapachess/profile... build
```

For WAYVM, retain `trusted-oidc: true` and remove the command that previously set the authentication flag and `--trace off`; the shared runner supplies both. Adopt the shared fixture above instead of its local renewal implementation. It does not need Mapachess's compiled-workspace preparation.

Review any other caller's command before updating its pin. Callers currently relying on additional flags such as `--pass-with-no-tests` require a separately reviewed compatible input before adoption; silently dropping an option or replacing it with a preparation command is not a migration. Do not add arbitrary shell arguments that can bypass shared execution policy.

### Production Lighthouse

The workflow waits for Vercel's Production deployment for the exact `main` commit. After a successful deployment with a trusted URL, it measures `production-url` five times and publishes the median-Performance report and score JSON through GitHub Pages. It does not run on PRs. Measurement uses the shared tooling’s frozen lockfile without installing the application or decrypting its assets.

Vercel can [skip an unaffected web project](https://vercel.com/docs/monorepos#skipping-unaffected-projects), for example when only native tests change. If `vercel[bot]` marks its matching Production deployment `inactive` with the exact description `Skipped - Not affected`, the workflow explains the skip in the run summary and succeeds without installing tools, measuring, uploading artifacts or publishing to Pages. The existing report remains available for the last measured revision.

Deployment failures and errors still fail immediately. Other inactive statuses and pending deployments keep the existing 15-minute wait limit. A green Vercel commit check alone never authorizes a measurement.

Preserve the existing retention and cancellation behavior. The workflows retain ordinary coverage, Playwright, XState, and complete Lighthouse artifacts for 14 days.

## Verification

XState and Lighthouse use the runtime and frozen lockfile in `.portfolio-ci`. Application checks keep the caller’s runtime. On Windows, both layouts passed repeat installs, XState comparisons against application history and Lighthouse report preparation from fixtures with Node 26.15.1 and pnpm 12.31.0. Verify hosted reporting and Pages publication in the adopting repository.

The shared repository’s [checks](https://github.com/DoctorDerek/DoctorDerekCICD/actions/workflows/verify.yml) run formatting, ESLint, TypeScript, and helper tests on PRs and `main`, then upload helper coverage to Codecov. They do not deploy a website or run consumer application tests.

Recorded hosted evidence for the initial integration:

- [Shared-helper checks and Codecov upload](https://github.com/DoctorDerek/DoctorDerekCICD/actions/runs/34932496450): passed.
- [DoctorDerek.com Preview Playwright, attempt 2](https://github.com/DoctorDerek/DoctorDerek.com/actions/runs/34925498520/attempts/2): passed using workflow revision `93e29ba0fcf1d35d8ff0040002816c36d763d966`.
- [DoctorDerek.com Production Lighthouse](https://github.com/DoctorDerek/DoctorDerek.com/actions/runs/34934638819): passed using the same workflow revision.

These runs verify the shared source and web pilot, not every consumer or native-device behavior. Inspect a run’s `referenced_workflows` when confirming which revision executed. A local check alone does not prove hosted uploads, Preview access, or Pages publication.

### Local checks

Use the Node version in `.node-version` and pnpm version in `package.json`, then run from this repository’s root:

```sh
pnpm install --frozen-lockfile
pnpm exec prettier --check .
node scripts/lint/checkTypeScriptLintCoverage.ts
pnpm lint
pnpm typecheck
pnpm test --coverage
```

`pnpm format` applies formatting fixes. Keep application tests in their application repositories. Existing XState/Lighthouse capability tests belong here; do not add workflow-text tests, evidence inventories, diagnostic processors, or a conformance framework during adoption.

## Maintenance

Change a capability here, verify it, and review it. When helper source changes, commit it first and update the helper checkout SHA in the reusable workflows. Then update the complete caller examples to the reviewed workflow SHA. Consumers adopt that revision explicitly; a shared merge does not silently update their automation.

A conforming consumer needs no PR. Differences outside the documented inputs require a specific incompatibility report and approval. Do not fork the implementation locally or add an installer, separately published npm package, service, or release bot. The existing repository's dev-only fixture export is consumed by immutable Git revision.

### MA’AM: paused, opt-in monthly maintenance

[MA’AM — Minimal-Attention Automated Maintenance](PACKAGE_UPDATER_SPEC.md) owns the requirements; [maam.json](maam.json) owns the initial Next.js solo policy. This named Renovate preset is disabled by default. Publishing it does not install an app, enroll this shared repository, alter existing CI callers, or activate maintenance. DoctorDerek.com remains the only approved pilot. Expo enrollment requires separate compatibility and native-release proof, not another web pilot.

| Policy                | Behavior                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Monthly consideration | The 23rd, 00:00–08:00 in `America/Los_Angeles`, including daylight-saving changes. This is a hosted-runner eligibility window, not a promised start time.                                                            |
| Scope                 | npm dependencies, development dependencies, lockfile maintenance, `.node-version`, and pnpm’s `packageManager` declaration. No Actions SHA or shared-workflow pin updates.                                           |
| Compatibility         | Preserve ordinary caret ranges and narrower zero-major ranges. Defer majors, out-of-range zero-major changes, replacements, rollbacks, pinning, and prereleases. Node and pnpm stay within their current major.      |
| Maturity              | Seven complete days with required publication timestamps. Node’s date-only release metadata receives a one-day buffer; pnpm enforces the package graph’s age during resolution and frozen installation.              |
| Activity              | One open PR and one branch at a time, with native one-per-hour PR/commit throttles. Automatic creation and refresh stay inside the monthly window. These are not hard monthly build, revision, or cost caps.         |
| Merge                 | GitHub platform auto-merge may finish an unchanged eligible candidate after the window, but only after the separately approved required checks and base-freshness enforcement.                                       |
| Attention             | No dashboard, assigned reviewers, assignees, or vulnerability-PR bypass. Native PR details retain evidence without an owner repair assignment. Deployment-failure emails remain enabled, including Preview failures. |

The eight-hour window replaces the original three-hour window because Mend’s active-job scheduler normally visits every four hours. Repository eligibility does not schedule the host itself: inactive or blocked repositories and queue delays can still miss the window. This is neither an exact start-time guarantee nor a build cap. [Hosted scheduling](https://docs.renovatebot.com/mend-hosted/job-scheduling/)

Renovate groups package and toolchain proposals together but deliberately creates lockfile maintenance as a separate candidate. The concurrency limits serialize them. A failed or otherwise blocked open candidate can therefore defer all remaining monthly work, including compatible updates. This quiet-deferral behavior was explicitly approved on Oct. 26, 2026; it narrows PU.AC19’s independent-progress requirement for this pilot. No automatic splitting, extra concurrent PR, custom queue, or owner repair deadline is introduced. Production remains unchanged by an unmerged candidate. A new revision must satisfy the schedule and obtain fresh checks; a post-merge release failure remains a release failure.

#### Current pilot setup, still paused

DoctorDerek.com’s merged setup was inspected on Oct. 29, 2026. Its `renovate.json` currently references the earlier immutable preset revision below; it has not adopted this shared schedule correction:

```json
{
  "$schema": "https://docs.renovatebot.com/renovate-schema.json",
  "extends": [
    "github>DoctorDerek/DoctorDerekCICD:maam#b630288d345c060c7ccb1e43cb1f193885969629"
  ],
  "enabled": false
}
```

Keep `enabled: false` until activation is separately authorized. Adoption of a newer preset revision is an explicit consumer change, not a consequence of merging this shared PR. Changing an existing shared-workflow pin does not enroll a repository. Other consumers must not copy this initial pilot profile as an implicit rollout. [Preset references](https://docs.renovatebot.com/config-presets/)

The consumer owns coherent tool declarations and installation settings:

- Use an eligible exact `.node-version`, not a floating `v24`, for reproducible local/CI/updater bootstrap. Keep its major aligned with `engines.node` and the supported hosting line. Candidate Node updates replace that existing owner; do not add another version file.
- Preserve the exact `packageManager` version and its integrity suffix. The paused pilot now uses Node 24.22.0 and pnpm 11.28.6, the combination verified by the disposable installation probes. The earlier pnpm 11.9.0 probe did not reject every missing-version-timestamp case using the maturity settings alone; that pilot prerequisite has been addressed, not waived. This shared PR changes neither toolchain.
- The pilot already has the following settings in its existing `pnpm-workspace.yaml`. Preserve its workspaces, overrides, registry configuration, and approved `allowBuilds`. Review any existing version-specific age exception explicitly, and do not add broad exclusions or a new trust-policy mechanism to make a candidate pass.

```yaml
minimumReleaseAge: 10080
minimumReleaseAgeStrict: true
minimumReleaseAgeIgnoreMissingTime: false
trustLockfile: false
```

The same configuration must govern updater resolution, local installation, CI, and Vercel frozen installation. Renovate’s release-age filter alone does not cover transitive resolution. Preserve existing integrity and install-script restrictions; the updater skips lifecycle scripts while generating artifacts, but application validation retains its existing approved build behavior. [Release-age boundaries](https://docs.renovatebot.com/key-concepts/minimum-release-age/), [pnpm installation policy](https://pnpm.io/settings/dependency-resolution)

#### Off-schedule runs: calendar exception, not safeguard bypass

An owner-requested manual run may relax the monthly calendar only. It must retain release maturity, required timestamps, deferred compatibility boundaries, native throttles, the one-open-candidate limit, package-manager installation policy, and required checks. A failed candidate still occupies its slot; “run now” does not authorize splitting it or opening another candidate. The pause remains authoritative.

Renovate 44.186.3’s native CLI parser was verified with the single override `--schedule="at any time"` and its default `forceCli: true`. It produces `force: { schedule: ["at any time"] }`, overriding both ordinary and lockfile-maintenance schedules without overriding `enabled: false` or the other policy values. This is a verified core invocation primitive, not an installed manual-run service or authorization to execute it against GitHub. [CLI override behavior](https://docs.renovatebot.com/self-hosted-configuration/#forcecli)

Do not substitute `checkedBranches`, force-create, or unverified Create/Rebase controls. The native `checkedBranches` path bypassed pending release-age checks in the negative-control probe; Renovate documents that bypass explicitly. Dashboard actions can also bypass native throttles. The pilot’s Dependency Dashboard remains disabled. [Checked-branch bypass](https://docs.renovatebot.com/self-hosted-configuration/#checkedbranches)

Enqueuing a Mend job alone does not remove repository scheduling. Before promising an operational off-schedule button or command, verify a hosted calendar-only control or obtain approval for a specifically scoped one-off invocation and its execution identity. Neither has been established for this pilot. Do not silently add a runner, workflow, token, or dashboard to close that gap. Hosted execution remains behind the activation gate.

#### Activation evidence gates

Do not activate merely because this preset validates or the shared PR passes:

1. Inspect the hosted app’s actual version/capabilities, selected-repository permission scope, and effective configuration. Enroll only `DoctorDerek/DoctorDerek.com` after approval; preserve unrelated installations. Reconcile competing update writers without changing unrelated workflows.
2. Obtain approval for necessary GitHub auto-merge and required-check settings. Verify actual current-SHA check identities, including delayed Preview Playwright and the successful Vercel build. The shared qualified-Preview correction is merged, but DoctorDerek.com still needs explicit adoption of the [compatible reviewed revision](https://github.com/DoctorDerek/DoctorDerekCICD/tree/f0b6bfc1cd1fb6a4506d52f0497372d48021d7c7) and hosted verification: `Playwright E2E Not Applicable` must not satisfy the required `Playwright E2E Tests` check. Missing, failed, cancelled, or stale applicable checks must block merging. Require an up-to-date base; a necessary rebase waits for the permitted window. Preserve deletion protection and human review of setup/agent-repair PRs. GitHub, not a new merge controller, owns completion outside the window. [Platform auto-merge requirements](https://docs.renovatebot.com/configuration-options/#platformautomerge)
3. Preserve deployment-failure emails for every project, including maintenance Preview failures. The owner explicitly retained these alerts on Oct. 29, 2026; this narrows the specification’s rejected-candidate-silence target, not the failure-alert channel. Do not disable, mute, or filter them. A failed Preview can still generate a Vercel email even when MA’AM assigns no repair task. Inspect actual notification outcomes during the approved demonstration without promising zero email or changing billing/account-security notifications.
4. Resolve the provider-managed Node patch boundary and the no-change-month production-refresh choice in PU.5.1/PU.6.5. A repository pin does not control Vercel’s patch rollout, and no changed dependency files means no fabricated PR or guaranteed fresh deployment.
5. Separately authorize a controlled hosted demonstration: one eligible candidate through real checks, bot merge, existing production release and Lighthouse, plus genuine rejection without owner demands. Inspect actual activity and notification outcomes. Retain evidence through existing PR/check/deployment records; no additional reporting service.

#### Verified locally; hosted pilot still pending

The policy was checked with Renovate 44.186.3. Disposable native-tool probes exercised actual website manifest extraction, compatible version selection, deferred boundaries, age rejection, grouping, a blocked candidate consuming the single PR slot, exact Node bootstrap selection, pnpm integrity updates, daylight-saving schedule boundaries, and generated/refreshed PR bodies. Registry/platform fixtures isolated those behaviors; they are not hosted executions.

The off-schedule probe passed 22 evidence cases through the native CLI parser, version lookup, grouping, and branch worker. It retained fresh/missing-timestamp rejection for new and existing branches, deferred majors, and native limits; an ordinary off-schedule invocation remained blocked. Dated Node fixtures verified the seven-day rule plus one-day buffer on both sides of the eligibility boundary. Both monthly schedule owners passed boundary assertions in Pacific daylight and standard time. The probe stopped at a mocked checkout boundary before artifact generation; it made no repository or hosted mutations. The separate pnpm probes below cover package-graph resolution, not a claim of an end-to-end hosted run.

With Node 24.22.0 and pnpm 11.28.6, real resolution and frozen-install probes selected mature direct/transitive packages and rejected fresh or missing-timestamp packages. A copied website dependency graph also resolved and installed with its existing overrides preserved; lifecycle scripts were suppressed in that disposable fixture. This proves installation compatibility, not application tests, a production build, or a deployment. All probes stayed outside Git; the shared repository’s existing checks remain unchanged.

The PR records exact verification results. Paused consumer setup is merged; adoption of this shared revision is not. App installation/scope, the operational off-schedule invocation, required-check enforcement, actual bot merge/release, notification outcomes, provider-runtime behavior, the no-change-month refresh decision, and Expo support remain activation/profile work—not claimed successes. No account settings or email preferences were changed.

## License

Copyright (c) 2026 Dr. Derek Austin, all rights reserved. See [LICENSE.txt](LICENSE.txt).
