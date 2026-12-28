import process from "node:process";
import console from "node:console";
import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";

if (!process.stdout.isTTY) {
  console.error(
    "Start the demo in a private interactive terminal to see disposable keys.",
  );
  process.exit(1);
}

const key = () => randomBytes(32).toString("hex");
const project = key();
const dispatch = key();
const reviewers = ["alice", "bob", "judge"].map((actor) => ({
  actor,
  project: "compare",
  key: key(),
}));
console.log("Private demo keys · discard after use");
console.log("Project key   " + project);
console.log("Dispatch key  " + dispatch);
for (const user of reviewers) console.log(user.actor.padEnd(14) + user.key);
const result = spawnSync("npm", ["run", "demo:compare"], {
  stdio: "inherit",
  env: {
    ...process.env,
    COMPARE_DISPATCH_KEY: dispatch,
    TRACE_KEYS: JSON.stringify({ compare: { read: project } }),
    REVIEW_KEYS: JSON.stringify(reviewers),
    PORT: "4000",
    WEB_PORT: "3000",
    TRACE_API_PORT: "4000",
  },
});
process.exitCode = result.status ?? 1;
