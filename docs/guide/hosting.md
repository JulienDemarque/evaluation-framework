## Self-host a source candidate

This playbook runs the synthetic pilot on one trusted machine. The API and web server listen only on loopback. Use Node.js 22, npm, Git, Bash, tar, gzip and shasum. For a durable installation prepare an empty, dedicated PostgreSQL database with a direct connection. The API needs permission to create and migrate its own schema. Keep real customer records and production credentials out of this exercise.

### Choose and verify a release candidate

The release owner checks out the intended revision in GitHub Actions and verifies that the CI job succeeded for that revision. For a pull request the candidate may be a test merge. Record the actual tested commit, base revision, review findings and artifact digest. Use the same run's gate report, quality evidence and source package. Check the story results, per-file coverage, load report and independent review. Stop on failed checks, missing evidence or an unreviewed change. The artifacts expire after seven days. Rebuild and reverify if they expire.

Extract the source artifact ZIP into a fresh private directory. Set `EXPECTED_REVISION` to the full commit ID from the trusted CI run. The following checks verify file consistency and the embedded revision. They cannot establish who produced an untrusted package.

```sh
set -eu
test "$(cat revision.txt)" = "${EXPECTED_REVISION:?Set the tested commit ID}"
shasum -a 256 -c evaluation-framework.tar.gz.sha256
test "$(gzip -dc evaluation-framework.tar.gz | git get-tar-commit-id)" = "$EXPECTED_REVISION"
mkdir candidate
tar -xzf evaluation-framework.tar.gz -C candidate
cd candidate
npm ci
npm run build
npm run smoke
```

The smoke test starts disposable instances with an ephemeral read key and memory storage, checks the production build and shuts them down. Use a clean candidate directory without local environment files. Keep the previous verified package and a [verified backup](operations.md) before upgrading. Never run two releases against the same database during a migration.

### Start the API and web server

Use separate private terminals in the candidate root. Have the operator inject `TRACE_KEYS` using the [project role configuration](app.md) and `TRACE_DATABASE_URL` for the dedicated PostgreSQL database into the API environment only. Leave `TRACE_DIR` unset. Use a fresh database for first use. On an existing database, startup runs migrations and may purge expired traces. Stop writers and review compatibility before continuing.

```sh
: "${TRACE_KEYS:?Provide project credentials}"
: "${TRACE_DATABASE_URL:?Provide the dedicated database URL}"
PORT=4000 node --import tsx apps/api/src/server.ts
```

In a clean terminal with no API secrets, start the built web server.

```sh
cd apps/web
TRACE_API_PORT=4000 ../../node_modules/.bin/next start -H 127.0.0.1 -p 3000
```

Open the [trace explorer](http://127.0.0.1:3000/) with the read key. A new database has no traces. The optional experiment dashboard and individual review accounts require separate configuration. The [guided demo](README.md) is the quickest way to explore populated examples.

### Monitor the running instance

In a third terminal, provide a read key as `PROBE_KEY` through a private environment. Use trusted local ports only. From the candidate root run the following command.

```sh
npm run --silent probe
```

Expect `{"api":"ok","guide":"ok","storage":"ok"}` and exit code 0. Use a local monitor to repeat this check, for example once a minute with a 15-second process deadline. Alert the operator on nonzero results or timeouts. Keep only timestamps and status codes. The script checks all three paths concurrently with ten-second deadlines and refuses redirects. Override `TRACE_API_PORT` and `WEB_PORT` together if the local ports change.

Exit code 2 means invalid configuration. Check the key format and numeric ports. Exit code 1 marks one or more failed checks.

- **api** checks the API liveness response. Inspect the process and port if it fails.
- **guide** checks the web server's public documentation. Confirm the build and web port.
- **storage** reads the authenticated trace list through the web proxy. Confirm the API port, reader role and database connectivity. A wrong role also fails this check. Pause writes if storage availability is uncertain.

Passing the probe does not verify writes, background jobs or provider calls. Monitor database capacity and failed jobs separately. Rehearse interruption with the [load drill](operations.md).

### Stop or roll back

Pause collectors and job dispatch, stop the web server and then the API with Ctrl+C, and confirm both processes exit. Preserve fresh writes and record any uncertain calls. If the schema changed, isolate a matching pre-upgrade backup and reconcile later work before switching back. Never downgrade a live schema in place. Restart the previous verified candidate with its compatible configuration, run the probe and verify representative data before resuming.

Record the tested revision, incident window, check results and rollback decision. Keep secrets out of reports. Review [remaining security risks](security.md). Production deployment, paid infrastructure and destructive migrations require separate approval.
