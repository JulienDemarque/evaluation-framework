import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { isDeepStrictEqual } from "node:util";
import { ExperimentClient, importDataset } from "@eval/sdk";
import type { Store } from "../apps/api/src/store.js";

type Credential = { project: string; read: string; ingest: string };
const workersPerProject = 4;
const rounds = 12;

async function seed(store: Store, project: string) {
  const dataset = importDataset(
    "load",
    JSON.stringify({ id: "sample", input: project, reference: project }),
  );
  const result = await new ExperimentClient().runExperiment({
    name: project,
    dataset,
    taskVersion: "1",
    repetitions: 2,
    task: ({ input }) => input,
    evaluators: [
      {
        id: "match",
        version: "1",
        min: 0,
        max: 1,
        direction: "higher",
        evaluate: ({ output, reference }) => Number(output === reference),
      },
    ],
  });
  await store.history.saveDataset(project, dataset);
  await store.experiments.save(project, result);
  return {
    experiments: [
      {
        id: result.manifest.id,
        name: project,
        datasetId: dataset.datasetId,
        datasetVersion: dataset.version,
        taskVersion: "1",
        repetitions: 2,
        examples: 1,
      },
    ],
  };
}

export async function workload(
  store: Store,
  origin: string,
  credentials: Credential[],
) {
  assert(/^http:\/\/127\.0\.0\.1:\d+$/.test(origin), "Expected loopback API");
  assert.equal(credentials.length, 4);
  assert.equal(new Set(credentials.map((c) => c.project)).size, 4);
  const projects = await Promise.all(
    credentials.map(async (c) => ({
      ...c,
      expected: await seed(store, c.project),
    })),
  );

  const latencies: number[] = [];
  async function request(
    path: string,
    key: string,
    expected: unknown,
    body?: string,
  ) {
    const start = performance.now();
    const response = await fetch(origin + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        authorization: "Bearer " + key,
        "content-type": "application/json",
      },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    const text = await response.text();
    latencies.push(performance.now() - start);
    assert.equal(response.status, 200);
    assert(
      isDeepStrictEqual(JSON.parse(text), expected),
      "Unexpected scoped API response",
    );
  }

  const start = performance.now();
  const workers = projects.flatMap(({ project, read, ingest, expected }) =>
    Array.from({ length: workersPerProject }, async (_, worker) => {
      for (let round = 0; round < rounds; round++) {
        // IDs collide across projects, while every project's span name is distinct.
        const traceId = (1 + worker * rounds + round)
          .toString(16)
          .padStart(32, "0");
        const span = {
          traceId,
          spanId: "1".repeat(16),
          name: project + ".lookup",
          startTimeUnixNano: "100",
          endTimeUnixNano: "200",
        };
        const batch = JSON.stringify({
          resourceSpans: [{ scopeSpans: [{ spans: [span] }] }],
        });
        await request("/v1/traces", ingest, {}, batch);
        await request("/v1/traces", ingest, {}, batch);
        await request("/api/v1/traces/" + traceId, read, {
          spans: [{ ...span, service: "unknown_service", status: 0 }],
          truncated: false,
        });
        await request("/api/v1/experiments", read, expected, "{}");
      }
    }),
  );
  await Promise.all(workers);
  const durationMs = performance.now() - start;
  assert.equal(latencies.length, workers.length * rounds * 4);
  latencies.sort((a, b) => a - b);
  const percentile = (fraction: number) =>
    latencies[Math.ceil(fraction * latencies.length) - 1];
  return {
    projects: projects.length,
    workers: workers.length,
    requests: latencies.length,
    durationMs,
    requestsPerSecond: (latencies.length * 1000) / durationMs,
    p50Ms: percentile(0.5),
    p95Ms: percentile(0.95),
    p99Ms: percentile(0.99),
  };
}
