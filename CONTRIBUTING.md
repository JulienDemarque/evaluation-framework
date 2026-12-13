# Contributing

## Workflow

1. Open or reference an issue describing the behavior and acceptance criteria.
2. Create a feature branch; avoid direct changes to `main`.
3. Include appropriate tests and documentation.
4. Open a pull request and wait for CI before merging.
5. Record significant architecture decisions in `docs/decisions/`.

## Local checks

```sh
npm install
npm run typecheck
npm test
npm run build
```

## Security

Never commit secrets, user data, production traces, or API keys. Use environment variables and synthetic data for examples. Report suspected vulnerabilities privately to maintainers rather than opening public issues with exploit details.
