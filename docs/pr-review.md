# Reviewing a pull request

The lead opens a draft using the [template](../.github/pull_request_template.md). Apply the same checklist in a comment on an existing PR. Record the full GitHub head SHA. For a local review on a different commit, compare the full Git tree IDs and record both revisions. A new head invalidates the previous decision until the differences have been reviewed.

## Quick pass on every PR

Send the base, head, changed paths, intended behavior and evidence to the [role reviewers](../.cursor/agents). Use read-only passes in waves. A reviewer may cover more than one specialty if qualified. Record which role they covered. Authors cannot verify their own changes. Include the agent name or human identity and a concrete observation, command result or link for each row.

| Role | What the reviewer should decide |
| --- | --- |
| Engineering | Can a maintainer follow the success and failure paths? Flag incorrect behavior, confusing names, unnecessary nesting and duplicated policy. Suggest the smallest useful refactor. |
| QA | Does an assertion prove each changed criterion? Try a failure, recovery and isolation case. Inspect the actual story results, including keyboard and narrow layouts when applicable. Test counts and coverage alone cannot prove acceptance. |
| SecOps | Can the wrong actor read or change data? Inspect credentials, logs, artifacts, untrusted inputs, dependencies and workflow permissions. |
| Architecture | Will existing clients and stored data keep working? Check versioning, statistics, dependency direction and upgrade constraints. |
| Product | Does the diff solve the stated user problem and preserve earlier criteria? Identify unfinished work. |
| Design | Check empty, loading, error and stale states, accessible names, focus order, responsive layout and evidence labels. |
| DevX | Can another developer use the change from a clean checkout? Check examples, public docs and actionable errors. |
| SRE | Check resource bounds, retries, rollback, smoke tests and checksummed delivery. |

Record **pass**, **block** or **unaffected**. Engineering, QA and SecOps must give an explicit pass or block even on documentation changes. Other reviewers can report unaffected after checking the diff and explaining why. Pending, missing, self-reviewed or blocked decisions prevent merge. For a blocker record impact, location, reproduction and required test. Have an independent reviewer retest the fix. Link nonblocking work to an issue with a verification plan.

## Before enabling auto-merge or merging

1. Re-read the current head and base, review threads and required approvals. Recheck the combined diff and tests after retargeting a stacked PR. An agent review cannot substitute for required GitHub approval.
2. Verify CI finished successfully for the current revision, inspect the quality evidence and confirm the tested source was delivered. For application changes check 100% statements, branches, functions and lines for each source file. Match every affected story to passing journeys and independent QA evidence.
3. Run the local format check against the saved checklist from the PR body or comment. Use a trusted checkout and the head SHA reported by GitHub.

   ```sh
   node .github/review/check.mjs "$HEAD_SHA" < review.md
   ```

   The check detects missing rows, unfinished decisions and stale revisions. The lead verifies reviewer identity, independence, evidence quality and GitHub status separately. It cannot grant approval or modify GitHub settings.
4. Resolve blockers before enabling auto-merge. Use the reviewed head for a direct merge if auto-merge is unavailable. Stop when the head changes. Respect all repository rules. Production deployments, paid services and destructive database migrations still require separate user approval.

Run `node --test .github/review/check.test.mjs` after changing the template or its checker.
