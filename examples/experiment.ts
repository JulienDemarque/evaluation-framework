import { ExperimentClient, importDataset } from "@eval/sdk";

const dataset = importDataset(
  "support",
  [
    { id: "returns", input: "Standard return window?", reference: "30 days" },
    { id: "delivery", input: "Standard delivery time?", reference: "3 days" },
    { id: "tracking", input: "Tracking included?", reference: "Yes" },
    { id: "pickup", input: "Nearest pickup location?", reference: null },
  ]
    .map((row) => JSON.stringify(row))
    .join("\n"),
);

const client = new ExperimentClient();
const experiment = await client.runExperiment({
  name: "Support policy",
  dataset,
  taskVersion: "synthetic-v1",
  parameters: { topK: 3 },
  repetitions: 3,
  task: ({ input, repetition }) => {
    // Simulate retrieving the sale policy on the first repetition.
    if (input === "Standard return window?")
      return repetition === 1 ? "14 days" : "30 days";
    if (input === "Standard delivery time?") return "3 days";
    if (input === "Tracking included?") return "Yes";
    return null;
  },
  evaluators: [
    {
      id: "exact",
      version: "1",
      min: 0,
      max: 1,
      direction: "higher",
      evaluate: ({ output, reference }) => Number(output === reference),
    },
    {
      id: "answered",
      version: "1",
      min: 0,
      max: 1,
      direction: "higher",
      evaluate: ({ output }) => Number(output !== null),
    },
  ],
});

globalThis.console.log(JSON.stringify(experiment, null, 2));
