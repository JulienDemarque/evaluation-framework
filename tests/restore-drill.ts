import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { url } from "./drill-postgres.js";
import process from "node:process";
import { seed } from "./restore-fixture.js";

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
  "10",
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
