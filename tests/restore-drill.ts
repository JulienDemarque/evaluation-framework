import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import process from "node:process";
import { seed } from "./restore-fixture.js";

// Only the private cluster booted by scripts/test-postgres.sh is supported.
const host = process.env.PGHOST;
assert(host && /^\/tmp\/eval-pg\.[a-zA-Z0-9]{8}$/.test(host));
assert.equal(process.env.HOME, host);
assert.equal(process.env.PGUSER, "eval_test");
assert.equal(process.env.PGPORT, "5432");
assert.equal(
  readFileSync(host + "/data/postmaster.pid", "utf8").split("\n")[4],
  host,
);
const url = (db: string) =>
  "postgresql://eval_test@" +
  encodeURIComponent(host) +
  ":5432/" +
  db +
  "?sslmode=disable";
const source = "eval_origin",
  target = "eval_recovered";
execFileSync("createdb", [source]);
execFileSync("createdb", [target]);
const verify = await seed(url(source));
const dump = execFileSync(
  "pg_dump",
  ["--format=custom", "--schema=eval_traces", source],
  { maxBuffer: 16 * 1024 * 1024 },
);
const checksum = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
const expected = checksum(dump);
function restore(bytes: Buffer) {
  assert(checksum(bytes) === expected, "Archive checksum mismatch");
  execFileSync(
    "pg_restore",
    [
      "--single-transaction",
      "--exit-on-error",
      "--no-owner",
      "--no-privileges",
      "--dbname",
      target,
    ],
    { input: bytes },
  );
}
const query = (sql: string) =>
  execFileSync(
    "psql",
    ["-XAt", "-v", "ON_ERROR_STOP=1", "-d", target, "-c", sql],
    { encoding: "utf8" },
  ).trim();
const damaged = Buffer.from(dump);
damaged[damaged.length - 1] ^= 1;
assert.throws(() => restore(damaged), /Archive checksum mismatch/);
assert.equal(query("SELECT to_regnamespace('eval_traces') IS NULL"), "t");
restore(dump);
assert.equal(
  query("SELECT max(version) FROM eval_traces.trace_migrations"),
  "9",
);
await verify(url(target));
process.stdout.write(
  JSON.stringify({
    drill: "RESTORE-01",
    sha256: expected,
    bytes: dump.length,
    damaged: "rejected",
    restored: "verified",
  }) + "\n",
);
