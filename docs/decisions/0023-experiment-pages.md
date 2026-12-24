# 0023 Page experiment summaries by archive ID

The original experiment list read every result before presenting a single row. A project became inaccessible from the dashboard once it exceeded 100 experiments or 8 MiB of combined results. DASH-02 replaces that list with a bounded query using the existing project and ID primary key.

## Read contract

POST an empty object to `/api/v1/experiments` to get the first 25 summaries. If the response includes `next`, pass its value as `{"after":"trial-025"}` on the next request. The last page omits `next`. The endpoint remains opt-in. Only read or legacy combined keys for the authenticated project can use it. A cursor is an exclusive lower bound, never an authorization credential. Malformed or mixed queries are rejected.

Order is database text order by ID, independent of display name. The SQL query reads up to 26 summary rows including a lookahead. The projection shortens names and task versions beyond 256 Unicode code points and appends an explicit truncation marker. Experiment IDs, dataset IDs, versions and full evidence remain unchanged. A visible summary over 64 KiB causes HTTP 413. Detail and paired comparison requests retain their existing archive, dataset and computation limits. The list protocol supports ordinary SDK-generated UUIDs. All query bodies must fit the 4 KiB request budget.

The browser retains the cursor trail and up to two selections by ID. A later insert can appear ahead of the current cursor or after it. Refresh to see a new traversal. This is a live list without snapshot isolation across requests.

## Integrity and migration

Schema 10 adds a text summary and its checksum to each experiment row. The checksum binds the summary to project, experiment, dataset ID, dataset version and evidence checksum. The insert publishes all fields atomically. A trigger invalidates the summary when a direct SQL update changes the evidence body. List requests verify the projection. Detail and comparison still verify the complete stored evidence. Checksums do not defend against a privileged writer.

During an offline upgrade, an exclusive table lock protects the backfill. The transaction reads one full experiment at a time, checks its checksum and identity in JavaScript and records the projection. This preserves escaped Unicode and avoids loading an entire archive into memory. Time scales with total archive bytes and database round trips. Provision space for the rewrite and transaction log. An inconsistent record rolls back the schema change. Stop writers and take a verified backup first. Previous binaries reject schema 10. Follow the [recovery guide](../guide/operations.md) to restore a compatible isolated database before reverting.

A separate cache would require explicit repair and synchronization. Offset pagination would repeatedly skip earlier rows. Keeping the projection with its immutable source avoids both costs. Legacy single-output run history and the review inbox use separate contracts and remain scale risks.
