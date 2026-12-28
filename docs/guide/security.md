## Threat model and access checklist

**Use this pilot on loopback with synthetic data only.** Keep the API, web server and database on a trusted host. Do not expose the pilot to the internet or use it for sensitive records. Passing the test suite establishes behavior on the tested revision. It does not authorize deployment.

### Where trust changes

1. **Browser to web app.** Anyone who can open the site can read these instructions and the local preview. Never put project data in the guide. The app sends bearer credentials to same-origin handlers. The proxy forwards requests to a fixed loopback API, with caching disabled. A compromised browser or local host can still see data during use.
2. **Collector or analyst to API.** A collector submits trace data. An analyst can read traces, completed runs and comparisons. Enabling the experiment dashboard also exposes archived inputs, references and outputs. A shared key gives its holder the full role. Use [separate project keys](app.md) and distribute each through a private channel. Keep the dashboard disabled unless every reader may inspect those records.
3. **Reviewer to evidence.** Individual credentials and assignment determine access. Reviewers see their own revisions. An adjudicator can see the assigned votes and make the final decision. Escalation copies the selected input and output into a separate review task. Inspect that disclosure before assigning it. A correction can become a future benchmark only through explicit curation.
4. **SDK to storage and providers.** Tasks and evaluators run as trusted local code with the caller's privileges. They can read data, make network calls and incur charges. Never execute an unreviewed callback or connect the pilot to a paid provider. Direct store callers supply project scope themselves. Database administrators can read or replace the stored evidence.
5. **Source and backups to operators.** Use a reviewed, checksummed source candidate and trusted backups. A digest stored beside data can detect accidental changes but a writer with access to both can replace both. Protect independent copies. Keep credentials, database dumps and review text out of source packages, tickets and CI logs.

### Comparison dispatch

Sending a pair requires read access plus a separate project dispatch secret. Never log request bodies or authorization headers. The dispatch secret travels in the JSON body. Distribute it only to trusted operators. This shared role records the creator as `comparison` and cannot identify the individual sender. Reviewers receive the complete input and both outputs even if the layout hides a field. Keep identifying details out of the data. Counterbalancing the answer order cannot guarantee anonymity. The private experiment, repetition and trace mapping persists beside the task in storage and backups. It has no automatic expiry.

### If a key is exposed

Stop every affected instance and pause collectors. Record the project, role and exposure window privately. Revoke the credential by removing it from every configuration, replace it with a fresh secret and restart. Follow the [rotation checks](app.md). Reissue a reviewer credential for the intended actor only. Check the old key against each instance. Expect 401 for a revoked bearer key. Rotate the dispatch secret independently and expect 403 when using the old secret with a valid read key. Check the replacement on both an allowed operation and a forbidden one.

Assume reachable outputs may have been copied. Inspect unexpected spans, decisions, exports and downstream benchmarks. Shared project credentials cannot identify an individual reader. Quarantine questionable evidence and follow [recovery procedures](operations.md) before reusing it.

### Retention and recovery

Trace visibility ends seven days after receipt. A missing trace can leave its output in an experiment, its content in a task and its correction in a curated dataset. These records and backup copies have no automatic coordinated deletion. Keep a project inventory and restrict access to every copy. Before restoring, identify records that must stay excluded. Keep the target offline until that list is reconciled. Destructive database changes require separate approval.

### Resource limits

The API limits each trace upload to 1 MiB and 500 spans. Dashboard queries accept at most 4 KiB per request. The server also limits archive sizes. These checks cannot prevent many concurrent requests or expensive reads of a large history. Stop intake during overload, preserve the last confirmed state and check for uncertain writes before retrying. A healthy liveness endpoint alone cannot prove that storage or review is usable.

### Release checks and open risks

These story IDs identify automated evidence in the candidate's quality report. Independent review is still required.

- **SecOps** — verify role denial, key rotation and cross-project isolation with ACCESS-01 and AUTH-02. Shared keys lack attribution and automatic expiry. Keep access local.
- **Review owner** — check assignment boundaries and disputed results with INBOX-01, ESCALATE-01 and AUDIT-01. Whole-event deletion and dishonest votes require independent evidence.
- **Data owner** — check dataset lineage and recovery with GOLD-01 and RESTORE-01. Define retention, restore exclusions and access to backup copies before collecting real data.
- **SRE** — verify outage recovery with LOAD-01. Check OTLP-01 and DASH-01 request limits with the oversized-request journey. See `apps/api/src/dashboard.test.ts` for archive limits. Bound history reads, establish workload budgets and test recovery from overload before shared hosting. Separate migration privileges from runtime access.
- **Release owner** — verify GATE-01 and the tested revision, review dependencies and inspect the candidate contents. Hold release if a required check is missing or a material finding is unresolved.

For background, see OWASP guidance on [secret management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) and [resource consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/).
