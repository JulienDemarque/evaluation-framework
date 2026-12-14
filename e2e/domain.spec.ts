import { expect, test } from "@playwright/test";
import {
  exportDataset,
  importDataset,
} from "../apps/api/src/domain/dataset.js";
import { evaluate, pairRuns } from "../apps/api/src/domain/experiment.js";

const jsonl =
  [
    '{"id":"two","input":2,"reference":4}',
    '{"id":"one","input":1,"reference":2}',
    '{"id":"zero","input":0,"reference":0}',
  ].join("\n") + "\n";

test("DATA-01 round-trip a versioned dataset and reject duplicate pairing IDs", () => {
  const original = importDataset("double", jsonl);
  const exported = exportDataset(original);
  expect(exported).toBe(jsonl);
  expect(importDataset("double", exported)).toEqual(original);
  expect(() => importDataset("double", jsonl + jsonl)).toThrow(/line 4/);
  const edited = importDataset(
    "double",
    jsonl.replace('"reference":4', '"reference":5'),
  );
  expect(edited.version).not.toBe(original.version);
  expect(exportDataset(original)).toBe(jsonl);
});

test("RUN-01 compare exact outcomes by ID, preserve missing scores and reject changed snapshots", async () => {
  const original = importDataset("double", jsonl);
  const restored = importDataset("double", exportDataset(original));
  const experiment = {
    projectId: "pilot",
    experimentId: "doubling",
    variantVersion: "1",
    parameters: {},
  };
  const baseline = await evaluate(
    { ...experiment, runId: "a", variantId: "identity" },
    original,
    async ({ input }) => input,
  );
  const config = { ...experiment, runId: "b", variantId: "double" };
  const candidate = await evaluate(
    config,
    restored,
    async ({ input }) => {
      if (input === 1) throw new Error("Synthetic timeout");
      return Number(input) * 2;
    },
    { maxAttempts: 2 },
  );
  expect(candidate.results[1].attempts.map((a) => a.status)).toEqual([
    "failed",
    "failed",
  ]);
  expect(
    pairRuns(baseline, {
      ...candidate,
      results: [...candidate.results.slice(1), candidate.results[0]],
    }),
  ).toEqual([
    { itemId: "two", left: 0, right: 1 },
    { itemId: "one", left: 0, right: null },
    { itemId: "zero", left: 1, right: 1 },
  ]);
  const revised = importDataset(
    "double",
    jsonl.replace('"reference":4', '"reference":5'),
  );
  const incompatible = await evaluate(
    { ...config, runId: "c" },
    revised,
    async ({ input }) => Number(input) * 2,
  );
  expect(() => pairRuns(baseline, incompatible)).toThrow(/Incompatible runs/);
  expect(exportDataset(restored)).toBe(jsonl);
});
