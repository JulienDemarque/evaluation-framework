## Recover a PostgreSQL project

Practice on synthetic data before relying on a backup. This exercise covers a dedicated PostgreSQL database and the application's `eval_traces` schema. It does not cover embedded storage, server credentials, external providers or PostgreSQL roles.

### Run the recovery drill

After [setup](README.md), install local PostgreSQL server and client tools from the same major version. Check that `pg_config --bindir` points to the directory containing initdb, pg_ctl, createdb, pg_dump, pg_restore and psql. Use an unprivileged account.

```sh
npm run drill:restore
```

The drill creates a private temporary cluster with no TCP listener. It uses two fresh databases, ignores your application database URL and keeps the small archive in memory. It deliberately changes a copy of the archive and checks that the target stays empty. It then restores the intact archive and verifies evidence through the application.

Look for `"damaged":"rejected"`, `"restored":"verified"`, successful shutdown and exit code 0. The digest identifies this particular archive and will change across drills. If shutdown fails, the script reports the retained temporary directory. Confirm ownership, inspect that cluster's log and resolve shutdown before cleaning up. Do not point the drill at an existing database.

### Before maintenance

1. Record the application revision, schema version, project inventory and backup time. Decide how much work can be lost and how long recovery can take. Keep configuration and secrets in separately protected storage.
2. Stop API processes, collectors and trusted SDK writers. Pause job dispatch and record outstanding external calls. Preserve the original database. Use a compatible [pg_dump](https://www.postgresql.org/docs/14/app-pgdump.html) with custom format for the dedicated database. Include the entire application schema, including migration history, triggers and sequences.
3. Protect the archive like the original data. Store an independently protected SHA-256 digest with the backup inventory. Enforce access and expiry policies on backups, which can retain traces past their seven-day live window.

### Restore in isolation

1. Verify the archive's origin and compare its digest with the independent record. Stop on mismatch. An archive can execute code during restore. Use a trusted source and a new empty database isolated from clients, collectors and model providers.
2. Use [pg_restore](https://www.postgresql.org/docs/14/app-pgrestore.html) with `--single-transaction --exit-on-error`. The drill uses one local role and skips permissions and ownership. For a real recovery, separately restore and verify the intended ownership and grants before admitting clients. Never clean or overwrite a live database during rehearsal.
3. Check the schema version and evidence counts before starting the matching server. Startup applies migrations and purges expired traces. Verify project isolation, a retained trace, repeated outputs and scores, a final review and its curated dataset version. Exercise a new disposable write and read it back. Run the [access checks](app.md) with separate credentials.
4. Compare changes after the backup with the isolated copy. Reconcile missing work and uncertain calls before resuming. A successful restore cannot recover later writes. Record the observed recovery time and any data gap. A local rehearsal gives no production recovery guarantee.

### If verification fails

Keep the restored copy disconnected. Preserve the failure evidence privately, investigate and try a fresh target with a verified backup. If the original still passes checks, return to its matching application and configuration only after accounting for any writes made during recovery. Obtain approval before a production cutover or destructive change.

### Exercise concurrent requests and database recovery

With the same local prerequisites as the restore drill, run this command from the repository root.

```sh
npm run drill:load
```

The exercise creates a disposable PostgreSQL cluster and a loopback API. It never takes a target URL. Four synthetic projects share one API process with a five-connection pool. Each has four workers running twelve rounds. Every round sends a span twice, reads the trace and lists the project's experiment. All projects use the same trace IDs so that mixing their records fails the exercise.

After these 768 requests, the drill stops only its private database. During this planned outage, idle connection errors are expected. The API must still answer `/health` while storage reads and writes return generic failures. The drill restarts the database, reads the earlier evidence and retries the failed write twice. It checks for one saved span and verifies all 192 earlier traces and four experiment lists through the same API process.

Look for `"recovered":true` and exit code 0. The quality artifact in CI includes `load-report.json` with the aggregate measurements. A failed request or wrong result blocks delivery. The timings are descriptive.

- **requestsPerSecond** divides the timed request count by elapsed seconds. Setup, outage and recovery are excluded.
- **p50Ms, p95Ms and p99Ms** use nearest ranks across the mixed workload, from starting each request through reading its response body. Each request has a ten-second deadline.
- **recoveryMs** measures the restart command through the first verified read. It excludes the deliberate downtime and subsequent integrity checks.

For diagnosis, compare repeated runs on the same host and software revision. This short local exercise shares a process between client and server and uses tiny datasets. It cannot predict capacity for large histories or establish a production uptime target. If a real storage check fails, pause writes and check database availability. Confirm saved identities before retrying. Do not assume an external inference or review submission can be safely repeated.

### Upgrade the experiment archive

Schema 10 adds experiment summaries for [paged comparisons](app.md). Stop all writers and verify a backup before starting the new API. Allow time and storage for a full pass over archived experiment data under a table lock. Each result is checked individually. Test on an isolated copy first and check a known pair across pages. If startup fails, preserve the original and investigate the backup. Do not bypass a failed integrity check. Older servers require their matching pre-upgrade database.

The browser requests up to 25 rows at a time. The summary shortens long names and task versions for display. An individual summary over 64 KiB still blocks that page. For a size error, check identifiers in the trusted source. Keep identifiers short and retain original evidence. Detail and comparison still have separate size limits.

### Upgrade the comparison review queue

Schema 11 adds a nullable private source mapping to review tasks. Stop all API instances first and verify a backup. Restart on an isolated copy. Confirm old assignments still open, send a new pair twice and check the inbox contains one assignment without source identifiers. Earlier servers reject schema 11. For rollback, restore a matching pre-upgrade backup in isolation and reconcile later assignments and decisions before resuming traffic. Never remove migration records.
