// Standalone, disposable API for the comparison demo and browser journeys.
// It never opens an existing database or calls a model.
import { definition, task } from "@eval/contracts/example";
import { buildApp } from "../apps/api/src/app.js";
import { projectKeys } from "../apps/api/src/routes.js";
import { openStore } from "../apps/api/src/store.js";
import { importDataset } from "../apps/api/src/domain/dataset.js";
import { evaluate } from "../apps/api/src/domain/experiment.js";
import { judgeRun } from "../apps/api/src/domain/judge.js";

const keys = projectKeys(process.env.TRACE_KEYS ?? "{}");
if (!Array.from(keys.values()).includes("compare"))
  throw Error("Set a disposable compare project key.");
const store = await openStore("memory://");
const dataset = importDataset(
  "support",
  [
    {
      id: "delivery",
      input: "How many days for standard delivery?",
      reference: 3,
    },
    {
      id: "returns",
      input: "How many days to return an order?",
      reference: 30,
    },
    { id: "tracking", input: "Is tracking included?", reference: true },
    {
      id: "pickup-" + "a".repeat(80),
      input: {
        question: "Which pickup point is open?",
        context: "No pickup locations available.",
      },
      reference: null,
    },
  ]
    .map((row) => JSON.stringify(row))
    .join("\n"),
);
const base = {
  projectId: "compare",
  experimentId: "support-policy",
  variantId: "retrieval",
  variantVersion: "1",
  parameters: { topK: 3 },
  runId: "baseline",
};
await store.history.saveDataset("compare", dataset);
const baseline = await evaluate(base, dataset, async ({ id }) => {
  if (id === "delivery") return 5;
  if (id === "returns") return 30;
  if (id === "tracking") return true;
  throw Error("no response");
});
const candidate = await evaluate(
  { ...base, runId: "candidate", variantVersion: "2", parameters: { topK: 5 } },
  dataset,
  async ({ id }) => {
    if (id === "delivery") return 3;
    if (id === "returns") return 14;
    if (id === "tracking") return true;
    return null;
  },
);
for (const run of [baseline, candidate]) {
  await store.history.saveRun("compare", run);
  const graded = await judgeRun(
    run,
    {
      runId: "judged-" + run.runId,
      provider: "synthetic",
      modelRevision: "fixture-1",
      rubric: { id: "match", version: "1", text: "Match the policy." },
    },
    async ({ input, prediction, reference }) => ({
      judgment:
        input === "Is tracking included?"
          ? null
          : {
              score: Number(prediction === reference),
              rationale: "Fixture comparison.",
            },
    }),
  );
  await store.history.saveRun("compare", graded);
}
await store.history.saveRun("compare", {
  ...baseline,
  experimentId: "archive",
  runId: "archived",
});
await store.jobs.submit("compare", { ...base, runId: "in-progress" }, dataset);
// A colliding run ID in a different project proves the list and reads are scoped.
await store.history.saveDataset("other", dataset);
await store.history.saveRun("other", {
  ...baseline,
  projectId: "other",
  experimentId: "private-other",
});
const reviewerKeys = process.env.REVIEW_KEYS;
if (reviewerKeys) {
  for (const id of ["returns-390", "returns-1280", "returns-errors"]) {
    await store.reviews.assign(
      { project: "compare", actor: "owner" },
      {
        id,
        queue: "support",
        target: "candidate/returns",
        definition,
        task,
        reviewers: ["alice", "bob"],
        adjudicator: "judge",
      },
    );
  }
}
const app = buildApp({ store, keys, reviewerKeys });
for (const signal of ["SIGINT", "SIGTERM"])
  process.once(signal, () => void app.close());
await app.listen({ port: Number(process.env.PORT ?? 4000), host: "127.0.0.1" });
