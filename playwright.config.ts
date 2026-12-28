import { defineConfig } from "@playwright/test";
import { randomBytes } from "node:crypto";
const key = process.env.PILOT_TEST_KEY ?? randomBytes(32).toString("hex");
process.env.PILOT_TEST_KEY = key;
const projects: Record<string, string> = { demo: key };
for (const role of ["design", "service", "other", "compare"]) {
  const name = role.toUpperCase() + "_TEST_KEY";
  projects[role] = process.env[name] ??= randomBytes(32).toString("hex");
}
const compare = {
  read: projects.compare,
  ingest: (process.env.COMPARE_INGEST_KEY ??= randomBytes(32).toString("hex")),
};
const pages = {
  read: (process.env.PAGES_TEST_KEY ??= randomBytes(32).toString("hex")),
};
const reviewers = ["alice", "bob", "judge", "empty"].map((actor) => {
  const name = actor.toUpperCase() + "_REVIEW_KEY";
  const key = (process.env[name] ??= randomBytes(32).toString("hex"));
  return { project: "compare", actor, key };
});
export default defineConfig({
  reporter: [["line"], ["./scripts/stories.ts"]],
  workers: 2,
  testDir: "./e2e",
  use: {
    baseURL: "http://127.0.0.1:3311",
    channel: process.env.CHROME_CHANNEL,
  },
  webServer: [
    {
      command: "node --import tsx examples/comparison.ts",
      url: "http://127.0.0.1:4311/health",
      env: {
        PORT: "4311",
        COMPARE_DISPATCH_KEY: (process.env.COMPARE_DISPATCH_KEY ??=
          randomBytes(32).toString("hex")),
        SEED_EXPERIMENT_PAGES: "1",
        TRACE_KEYS: JSON.stringify({ ...projects, compare, pages }),
        REVIEW_KEYS: JSON.stringify(reviewers),
        TRACE_DATABASE_URL: "",
        TRACE_DIR: "memory://",
      },
    },
    {
      command: "npm run dev -w @eval/web",
      url: "http://127.0.0.1:3311",
      env: { WEB_PORT: "3311", TRACE_API_PORT: "4311" },
    },
  ],
});
