import type { Execution, Manifest, Slot } from "@eval/sdk";
import { canonical, type Json } from "@eval/contracts/json";
import { sql } from "drizzle-orm";
import { digest, history } from "./history.js";

type Row = Slot & {
  body: string | null;
  checksum: string | null;
  operator: string | null;
  reason: string | null;
};
const encode = (value: unknown) => canonical(value as Json);
function required(input: string) {
  if (!input.trim())
    throw Error("Missing checkpoint identity or audit evidence");
}

// A trusted caller binds one stable invocation key before entering the SDK.
export function checkpoint(
  db: Parameters<typeof history>[0],
  project: string,
  key: string,
) {
  required(key);
  const scope = sql`project=${project} AND invocation=${key}`;
  async function registration() {
    const { rows } = await db.execute<{
      id: Manifest["id"];
      plan: string;
      checksum: string;
    }>(sql`SELECT id,plan,checksum FROM sdk_invocations WHERE ${scope}`);
    const row = rows[0];
    if (
      !row ||
      digest(encode([project, key, row.id, row.plan])) !== row.checksum
    )
      throw Error("Missing or corrupt registration");
    return row;
  }
  async function slots() {
    const { rows } = await db.execute<Row>(
      sql`SELECT example AS "exampleId", repetition::float8 AS repetition,trace AS "traceId",span AS "spanId",body,checksum,operator,reason FROM sdk_slots WHERE ${scope} ORDER BY sequence`,
    );
    return rows;
  }
  async function begin(manifest: Manifest) {
    const { id, ...definition } = manifest;
    const plan = encode(definition);
    const { datasetId, datasetVersion } = definition;
    if (!(await history(db).loadDataset(project, datasetId, datasetVersion)))
      throw Error("Dataset unavailable");
    await db.execute(sql`INSERT INTO sdk_invocations(project,invocation,id,dataset,version,plan,checksum)
 VALUES(${project},${key},${id},${datasetId},${datasetVersion},${plan},${digest(encode([project, key, id, plan]))})
 ON CONFLICT(project,invocation) DO NOTHING`);
    const stored = await registration();
    if (stored.plan !== plan) throw Error("Conflicting invocation plan");
    const completed = (await slots()).map((row) => {
      if (row.body === null) throw Error("Unresolved execution");
      if (
        digest(
          encode([project, key, stored.id, row.body, row.operator, row.reason]),
        ) !== row.checksum
      )
        throw Error("Corrupt checkpoint");
      return JSON.parse(row.body) as Execution;
    });
    return { id: stored.id, completed };
  }
  async function claim(id: string, slot: Slot) {
    const { rows } =
      await db.execute(sql`INSERT INTO sdk_slots(project,invocation,id,example,repetition,trace,span)
 VALUES(${project},${key},${id},${slot.exampleId},${slot.repetition},${slot.traceId},${slot.spanId}) ON CONFLICT DO NOTHING RETURNING trace`);
    if (!rows.length) throw Error("Execution already claimed");
  }
  async function commit(
    id: string,
    execution: Execution,
    operator: string | null,
    reason: string | null,
  ) {
    const body = encode(execution);
    const checksum = digest(encode([project, key, id, body, operator, reason]));
    const { rows } =
      await db.execute(sql`UPDATE sdk_slots SET body=${body},checksum=${checksum},operator=${operator},reason=${reason}
 WHERE ${scope} AND id=${id} AND example=${execution.exampleId} AND repetition=${execution.repetition}
 AND trace=${execution.traceId} AND span=${execution.spanId} AND body IS NULL RETURNING trace`);
    if (!rows.length) throw Error("Stale execution");
  }
  async function inspect() {
    return (await slots()).map(
      ({ exampleId, repetition, traceId, spanId, operator, reason, body }) => ({
        exampleId,
        repetition,
        traceId,
        spanId,
        operator,
        reason,
        completed: body !== null,
      }),
    );
  }
  async function confirmFailure(
    trace: string,
    operator: string,
    reason: string,
  ) {
    required(operator);
    required(reason);
    const { id, plan } = await registration();
    const row = (await slots()).find((r) => r.traceId === trace);
    if (!row) throw Error("Unknown execution");
    const { exampleId, repetition, traceId, spanId } = row;
    const { evaluators } = JSON.parse(plan) as Omit<Manifest, "id">;
    await commit(
      id,
      {
        exampleId,
        repetition,
        traceId,
        spanId,
        status: "failed",
        scores: evaluators.map(({ id, version }) => ({
          id,
          version,
          status: "task_failed",
          score: null,
        })),
      },
      operator,
      reason,
    );
  }
  return {
    begin,
    claim,
    finish: (id: string, execution: Execution) =>
      commit(id, execution, null, null),
    inspect,
    confirmFailure,
  };
}
