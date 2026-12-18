import { expect, test } from "@playwright/test";
import { compareExperiments, ExperimentClient, importDataset } from "@eval/sdk";
import { mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openStore } from "../apps/api/src/store.js";

test("ARCHIVE-01 recover original repeated evidence and paired estimates after trace expiry", async () => {
  const snapshot = importDataset(
    "support",
    '{"id":"delivery","input":"when","reference":3}\n{"id":"pickup","input":"where","reference":null}',
  );
  let calls = 0,
    grades = 0;
  const run = (version: string, repetitions = 3) =>
    new ExperimentClient().runExperiment({
      dataset: snapshot,
      name: "policy",
      taskVersion: version,
      repetitions,
      task: ({ exampleId }) => {
        calls++;
        if (exampleId === "pickup") return null;
        return version === "1" ? 5 : 3;
      },
      evaluators: ["exact", "quality"].map((id) => ({
        id,
        version: "1",
        min: 0,
        max: 1,
        direction: "higher" as const,
        evaluate: ({ reference, output, repetition, exampleId }) => {
          grades++;
          if (
            version === "2" &&
            id === "quality" &&
            exampleId === "pickup" &&
            repetition === 2
          )
            throw Error("synthetic missing judgment");
          return Number(output === reference);
        },
      })),
    });
  const baseline = await run("1"),
    candidate = await run("2"),
    incompatible = await run("3", 1);
  const a = baseline.manifest.id,
    b = candidate.manifest.id;
  const { traceId, spanId } = candidate.executions[0];
  const changed = {
    ...baseline,
    manifest: { ...baseline.manifest, name: "revised" },
  };
  const dir = await mkdtemp(join(tmpdir(), "archive-story-"));
  let now = Date.UTC(2026, 0, 1);
  const open = () => openStore(dir, () => now);
  try {
    const store = await open();
    const archive = store.experiments;
    let original;
    try {
      await expect(archive.save("demo", baseline)).rejects.toThrow();
      await store.history.saveDataset("demo", snapshot);
      await expect(
        archive.save("demo", {
          ...baseline,
          executions: baseline.executions.slice(1),
        }),
      ).rejects.toThrow();
      const repeated = structuredClone(baseline);
      repeated.executions[1].traceId = repeated.executions[0].traceId;
      await expect(archive.save("demo", repeated)).rejects.toThrow();
      expect(await archive.load("demo", a)).toBeUndefined();
      for (const result of [baseline, candidate, incompatible, baseline])
        expect(await archive.save("demo", result)).toStrictEqual(result);
      await expect(archive.save("demo", changed)).rejects.toThrow();
      expect(await archive.load("demo", a)).toStrictEqual(baseline);
      for (const invalid of [a, incompatible.manifest.id, "missing"]) {
        await expect(
          archive.analyze("demo", "invalid", a, invalid),
        ).rejects.toThrow();
        expect(await archive.readAnalysis("demo", "invalid")).toBeUndefined();
      }
      const analyze = () => archive.analyze("demo", "release", a, b);
      const [first, retry] = await Promise.all([analyze(), analyze()]);
      original = first;
      expect(retry).toStrictEqual(first);
      expect(first).toMatchObject({
        id: "release",
        project: "demo",
        checksum: expect.stringMatching(/^[a-f0-9]{64}$/),
      });
      expect(Number.isFinite(Date.parse(first.createdAt))).toBe(true);
      expect(first.report).toStrictEqual(
        compareExperiments(snapshot, baseline, candidate),
      );
      expect(first.report.evaluations).toMatchObject([
        { id: "exact", paired: 2 },
        { id: "quality", paired: 1 },
      ]);
      await expect(archive.analyze("demo", "release", b, a)).rejects.toThrow();
      expect(await archive.load("other", a)).toBeUndefined();
      expect(await archive.readAnalysis("other", "release")).toBeUndefined();
      await expect(archive.analyze("other", "release", a, b)).rejects.toThrow();
      await store.history.saveDataset("other", snapshot);
      await archive.save("other", changed);
      await archive.save("other", candidate);
      const other = await archive.analyze("other", "release", b, a);
      expect(other.report).toStrictEqual(
        compareExperiments(snapshot, candidate, changed),
      );
      await store.save("demo", [
        {
          traceId,
          spanId,
          name: "lookup",
          service: "sdk",
          status: 1,
          startTimeUnixNano: "1700000000000000000",
          endTimeUnixNano: "1700000000000000001",
        },
      ]);
      expect(await store.read("demo", traceId)).toHaveLength(1);
    } finally {
      await store.close();
    }
    now += 8 * 86400000;
    const reopened = await open();
    try {
      expect(await reopened.read("demo", traceId)).toHaveLength(0);
      const saved = reopened.experiments;
      expect(await saved.load("demo", a)).toStrictEqual(baseline);
      expect(await saved.load("demo", b)).toStrictEqual(candidate);
      expect(await saved.load("other", a)).toStrictEqual(changed);
      expect(await saved.readAnalysis("demo", "release")).toStrictEqual(
        original,
      );
      expect(await saved.analyze("demo", "release", a, b)).toStrictEqual(
        original,
      );
      expect(
        (await saved.readAnalysis("other", "release"))?.report,
      ).toStrictEqual(compareExperiments(snapshot, candidate, changed));
      expect({ calls, grades }).toEqual({ calls: 14, grades: 28 });
    } finally {
      await reopened.close();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
