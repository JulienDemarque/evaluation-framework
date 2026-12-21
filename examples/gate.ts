import { createQualityGate, ExperimentClient, importDataset } from "@eval/sdk";
import process from "node:process";
async function main() {
  const scenario = process.argv[2] ?? "pass";
  const dataset = importDataset(
    "support",
    ["30 days", "3 days", "Yes", "In store"]
      .map((reference, i) =>
        JSON.stringify({ id: "private-row-" + i, input: i, reference }),
      )
      .join("\n"),
  );
  const repetitions = 3;
  const gate = createQualityGate({
    policyVersion: "support-v1",
    datasetId: dataset.datasetId,
    datasetVersion: dataset.version,
    baselineTask: "baseline",
    candidateTask: "candidate",
    minimumExamples: 4,
    repetitions,
    rules: [
      {
        id: "exact",
        version: "1",
        min: 0,
        max: 1,
        direction: "higher",
        maxMeanDrop: 0,
        maxRegressions: 0,
      },
      {
        id: "errors",
        version: "1",
        min: 0,
        max: 1,
        direction: "lower",
        maxMeanDrop: 0,
        maxRegressions: 0,
      },
    ],
  });
  const client = new ExperimentClient();
  function run(candidate: boolean) {
    return client.runExperiment({
      name: "Private evaluation",
      dataset,
      taskVersion: candidate ? "candidate" : "baseline",
      repetitions,
      parameters: { model: "private-model" },
      task: ({ input }) => {
        if (candidate && input === 0) {
          if (scenario === "missing") throw Error("No prediction");
          if (scenario === "regress") return "14 days";
        }
        if (!candidate && input === 1) return "5 days";
        return ["30 days", "3 days", "Yes", "In store"][Number(input)];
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
          id: "errors",
          version: "1",
          min: 0,
          max: 1,
          direction: "lower",
          evaluate: ({ output, reference }) => Number(output !== reference),
        },
      ],
    });
  }
  if (
    !["pass", "regress", "missing"].includes(scenario) ||
    process.argv.length > 3
  )
    throw Error();
  return gate(dataset, await run(false), await run(true));
}
try {
  const report = await main();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  process.exitCode = report.exitCode;
} catch {
  process.stdout.write(
    JSON.stringify({ status: "invalid", exitCode: 2 }) + "\n",
  );
  process.exitCode = 2;
}
