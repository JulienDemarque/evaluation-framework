import { ExperimentClient, importDataset } from "@eval/sdk";

const dataset = importDataset(
  "support",
  '{"id":"returns","input":"Return window?","reference":"30 days"}',
);
const client = new ExperimentClient();
const result = await client.runExperiment({
  name: "Returns policy",
  dataset,
  taskVersion: "policy-v1",
  repetitions: 3,
  task: ({ repetition }) => (repetition === 1 ? "14 days" : "30 days"),
  evaluators: [
    {
      id: "exact",
      version: "1",
      direction: "higher",
      min: 0,
      max: 1,
      evaluate: ({ output, reference }) => Number(output === reference),
    },
  ],
});

globalThis.console.log(
  JSON.stringify(result.executions.map((row) => row.scores[0].score)),
);
