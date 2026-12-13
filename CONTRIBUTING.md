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
