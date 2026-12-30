# DoctorDerekCICD

[![Shared Helper Checks](https://github.com/DoctorDerek/DoctorDerekCICD/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/DoctorDerek/DoctorDerekCICD/actions/workflows/verify.yml)
[![Codecov](https://codecov.io/gh/DoctorDerek/DoctorDerekCICD/branch/main/graph/badge.svg)](https://app.codecov.io/gh/DoctorDerek/DoctorDerekCICD)

Shared GitHub Actions workflows and development configuration for TypeScript projects built with Next.js or Next.js + Expo.

I built this to keep testing and performance reporting consistent across my portfolio without maintaining separate implementations in every repository. Each application keeps its tests, framework settings, and platform-compatible dependencies. Small caller workflows supply application preparation, quality commands, report paths, and the production URL. The shared Playwright workflow owns browser-test execution, progress reporting, and suite and job deadlines.

## What it runs

- TypeScript lint-configuration coverage, ESLint reporting, and strict TypeScript checks.
- Vitest application coverage with Codecov, plus native Jest coverage where the application has native tests.
- Playwright browser tests against successful Vercel Preview deployments. For [shared Preview files](USAGE.md#reading-the-playwright-pr-comment), the existing PR comment separates test outcomes, delivery errors and early client closures.
- Shared Playwright fixtures that renew existing GitHub OIDC identities for protected Previews, without new secrets or account setup.
- XState v5 state-machine diff visualizations in pull requests.
- Production mobile Lighthouse measurements: five runs, with the median-Performance report published through GitHub Pages.

Test failures remain failures while available reports are retained for debugging. Application coverage stays with the application; this repository tests its shared XState and Lighthouse helpers separately.

## How it fits together

The shared workflows own quality checks, Preview browser tests and production measurements. A companion workflow can recover a browser check when its Preview was ready before the PR opened. Each consumer pins a reviewed commit SHA, so shared changes reach an application through an explicit revision update.

The `doctorderek-cicd` Git package provides TypeScript profiles and shared ESLint and Prettier configurations for standalone Next.js sites and Next.js + Expo workspaces. Applications keep their ordinary commands and can update their package pin independently of their workflow pins. See [Shared configuration](USAGE.md#shared-configuration) for host requirements, adoption checks and rollback.

See the complete caller examples for [Next.js](examples/nextjs/) and [Next.js + Expo](examples/nextjs-expo/), or read [USAGE.md](USAGE.md) for configuration and maintenance.

[DoctorDerek.com](https://www.doctorderek.com/) uses these three caller workflows:

- [eslint-vitest-xstate.yml](https://github.com/DoctorDerek/DoctorDerek.com/blob/main/.github/workflows/eslint-vitest-xstate.yml)
- [playwright.yml](https://github.com/DoctorDerek/DoctorDerek.com/blob/main/.github/workflows/playwright.yml)
- [lighthouse.yml](https://github.com/DoctorDerek/DoctorDerek.com/blob/main/.github/workflows/lighthouse.yml)

Built by [Dr. Derek Austin](https://www.doctorderek.com/).

## License

Copyright (c) 2026 Dr. Derek Austin, all rights reserved. See [LICENSE.txt](LICENSE.txt).
