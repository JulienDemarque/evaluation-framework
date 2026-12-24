import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import process from "node:process";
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
export const socket = host;
export const url = (db: string) =>
  "postgresql://eval_test@" +
  encodeURIComponent(host) +
  ":5432/" +
  db +
  "?sslmode=disable";
