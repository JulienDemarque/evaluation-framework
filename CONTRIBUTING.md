# Contributing

## Workflow

1. Open or reference an issue describing the behavior and acceptance criteria.
2. Create a feature branch; avoid direct changes to `main`.
3. Include appropriate tests and documentation.
4. Open a pull request and wait for CI before merging.
5. Record significant architecture decisions in `docs/decisions/`.

## Local checks

```sh
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```

## Security

Never commit secrets, user data, production traces, or API keys. Use environment variables and synthetic data for examples. Report suspected vulnerabilities privately to maintainers rather than opening public issues with exploit details.

Use Node 22 (`nvm use`) at the repository root. Run `npm run format` to
format source files. Commit package-lock.json with dependency changes.
Run `npm run dev` and check `curl http://localhost:4000/health` for
`{"status":"ok","service":"evaluation-api"}` and open http://localhost:3000.

## API and security baseline

Keep liveness public and free of dependency details. Version product routes
under /api/v1. Use JSON, UTC timestamps, opaque string IDs and stable
`{"error":{"code":"..."}}` failures. Follow upstream contracts on protocol routes.
Validate and bound inputs, authorize before parsing data, derive project scope
from credentials and include it in every storage operation. Return 404 for
inaccessible records. Never log credentials, payloads or raw query strings.
Use loopback for development and HTTPS for remote access. Keep secrets
outside source control. Require isolation tests, redaction and retention
before accepting real data.

If port 3000 is occupied, run `WEB_PORT=3100 npm run dev` and visit http://127.0.0.1:3100.

## Release verification

Use Node 22, stop local development servers and reserve ports 3311 and 4311.
Run `npm ci`, `npx playwright install --only-shell chromium`, then
`npm run verify`. Smoke tests start isolated production-mode processes
before the browser suite starts Next development mode.

CI builds and exercises the extracted source from `bash scripts/package.sh`.
The package includes committed files only. Download the seven-day source
artifact from a successful CI run. Compare revision.txt with the run's
checkout SHA (a merge revision for PRs). In the extracted artifact run
`shasum -a 256 -c evaluation-framework.tar.gz.sha256` before unpacking.
Rebuild with Node 22 and npm ci. The checksum detects corruption and does
not authenticate the publisher. Treat PR artifacts as untrusted previews.
Only successful main builds are candidates for later manual promotion.
For recovery, retrieve and verify a previously successful main artifact
or rerun its workflow. Review database compatibility before any rollback.
No job deploys, publishes a release or merges.

## Web dependency checks

The root npm override pins Next.js to the same PostCSS release used by Vite.
The earlier Next.js dependency on PostCSS 8.4.31 triggered production audit
findings. After a Next.js update, try removing the override in a separate
branch. Regenerate the lockfile and check the installed tree before keeping
the change.

```sh
npm ci
npm ls postcss
npm audit --omit=dev --registry=https://registry.npmjs.org
npm run verify
```

Confirm Next.js resolves a patched version and test both the production
build and browser layouts. Audit results depend on the registry's current
advisories. Keep the lockfile and override changes together.

## Story acceptance

PM records each user outcome and its observable criteria in
`docs/stories.json`. The designer checks loading, empty, success and error
states plus keyboard and mobile behavior. Tag Playwright test titles with
the relevant story IDs. Exercise the supported entry point, including the
real SDK, database or in-process API when those are the product interface.

On Node 22 with PostgreSQL server tools installed, run `npm run coverage`
and `npm run stories`. The first checks every application TypeScript file
under apps/*/src with a per-file 100% threshold for lines, statements,
functions and branches. The second fails for missing or unknown story IDs.
Tests, build tooling, samples and CSS are outside the application metric.
Keep assertions meaningful and do not narrow coverage to make CI pass.

CI publishes story-results.json and coverage-summary.json alongside the
separate source candidate. Independent QA must rerun the journeys and
compare assertions with every criterion. Report gaps, revision and verifier
type in the PR. Human verification must be recorded by an actual reviewer.

## User documentation

Update the relevant [public guide](docs/guide/README.md) with each change to the UI, SDK or setup. Use runnable synthetic examples with expected results and explain recovery for likely errors. Keep implementation proposals in the roadmap. The app serves the same Markdown at /docs. Add new chapter paths to `apps/web/src/app/docs/page.tsx`. Run `npx playwright test e2e/guide.spec.ts` to check navigation, sample execution and the quickstart source against the printed example.

## Web components

The web workspace uses Tailwind CSS v4 through PostCSS. Keep shared color
and radius tokens in `apps/web/src/app/globals.css`. The theme and utilities
scan `apps/web/src`. Preflight is intentionally omitted because the existing
comparison and review pages rely on browser defaults. Use semantic colors,
native labels and a visible keyboard focus state. Verify narrow and wide
layouts when replacing existing controls.

The [shadcn/ui](https://ui.shadcn.com/docs/installation/manual) configuration
lives in `apps/web/components.json`. Button, Input and Badge are checked-in
New York registry sources in `apps/web/src/components/ui` with their MIT
notice. They use the local `cn` helper and the individual Radix Slot package.
To add a component, run the shadcn CLI from `apps/web` and review the source,
imports, license and lockfile diff. Keep imports compatible with the root
Vitest runner. Run `npm run verify` from the repository root.
