# Evaluation Framework

Open-source-first workbench for AI observability, human and automated evaluation, and statistically defensible experiments.

**Status:** early scaffold, not production-ready.

## Quick start

Requires Node.js 22+ and npm.

```sh
npm ci
npm run dev
```

- Web: http://localhost:3000
- API: http://localhost:4000/health

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

The first milestone is intentionally lightweight. Persistence, authentication, tracing, and evaluation workflows remain upcoming work.

Read [architecture](docs/architecture/overview.md), [roadmap](docs/roadmap.md), and [contribution guidelines](CONTRIBUTING.md).
