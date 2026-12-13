# ADR 0004 — PostgreSQL trace storage

Keep PGlite for the single-process pilot. Offer node-postgres with a pool
of up to five clients per API process for concurrent writers. Both use
the same Drizzle queries. Keep clocks synchronized since expiry uses
receipt time from each API process.

Reserve eval_traces exclusively for this application on external PostgreSQL.
Use direct connections that honor the startup search path. Omit custom
connection options. Selection is explicit. A failed PostgreSQL connection
must never silently switch to an empty embedded store.

Migration 1 runs under a transaction-scoped advisory lock. It adopts
the embedded pilot table, creates the receipt-time index and records the
version. A fresh external database starts with empty tables. Refuse an
unversioned external spans table or unknown migration version before
running retention. Visibility ends seven days after receipt and startup
and hourly cleanup remove expired spans.

Changing the backend does not transfer history. Back up the source and
stop writers before switching. To revert, stop new writers and restore
the prior configuration. Preserve any newly written data separately.
No rollback drops tables. The original embedded schema remains readable.
A destructive migration needs explicit approval.

Run the embedded upgrade test and separate PostgreSQL integration script.
The latter uses a fresh private cluster. Never point its disposable URL at
existing data. Real tenant use still requires access and redaction review.
