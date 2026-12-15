import { createHash } from "node:crypto";
import { z } from "zod";
import { canonical, type Json } from "./dataset.js";
import type { Run } from "./experiment.js";

const id = z
  .string()
  .min(1)
  .refine((value) => value === value.trim());
const units = z.number().int().nonnegative();
const config = z.strictObject({
  runId: id,
  provider: id,
  modelRevision: id,
  rubric: z
    .strictObject({ id, version: id, text: z.string().trim().min(1) })
    .readonly(),
  budget: z
    .strictObject({
      maxCalls: units,
      maxMicros: units,
      maxInputTokens: z.number().int().positive(),
      maxOutputTokens: z.number().int().positive(),
    })
    .readonly()
    .optional(),
  pricing: z
    .strictObject({ version: id, inputMicros: units, outputMicros: units })
    .readonly()
    .optional(),
});
const answer = z.strictObject({
  score: z.union([z.literal(0), z.literal(1)]),
  rationale: z.string().trim().min(1).max(2000),
});
const usage = z
  .strictObject({ inputTokens: units, outputTokens: units })
  .readonly();
const envelope = z.strictObject({
  judgment: z.unknown(),
  usage: z.unknown().optional(),
});
type Options = z.infer<typeof config>;
export type JudgeDefinition = Readonly<
  Omit<Options, "runId" | "pricing"> & {
    id: "structured-judge";
    version: string;
    pricing: NonNullable<Options["pricing"]> | null;
  }
>;
export type Judgment = Readonly<{
  status:
    "completed" | "failed" | "skipped" | "invalid_output" | "invalid_usage";
  skipReason?: "prediction" | "calls" | "cost" | "uncertain";
  rationale: string | null;
  usage: z.infer<typeof usage> | null;
  costMicros: number | null;
  startedAt: string | null;
  finishedAt: string | null;
}>;
export type Judge = (
  task: Readonly<{
    input: Json;
    reference: Json;
    prediction: Json;
    rubric: Options["rubric"];
  }>,
) => Promise<unknown>;

const empty = { usage: null, costMicros: null, rationale: null };
function parseReply(raw: unknown, pricing: JudgeDefinition["pricing"]) {
  const reply = envelope.safeParse(raw);
  if (!reply.success)
    return { ...empty, status: "invalid_output" as const, score: null };
  const tokens = usage.optional().safeParse(reply.data.usage);
  if (!tokens.success)
    return { ...empty, status: "invalid_usage" as const, score: null };
  const counts = tokens.data ?? null;
  let costMicros: number | null = null;
  if (counts && pricing) {
    const cost =
      counts.inputTokens * pricing.inputMicros +
      counts.outputTokens * pricing.outputMicros;
    if (Number.isSafeInteger(cost)) costMicros = cost;
  }
  const result = answer.safeParse(reply.data.judgment);
  return {
    usage: counts,
    costMicros,
    ...(result.success
      ? { status: "completed" as const, ...result.data }
      : { status: "invalid_output" as const, score: null, rationale: null }),
  };
}

// Create a new scored run. Prediction status and attempts belong to the original
// variant, while each judgment records its own outcome and timing.
export async function judgeRun(source: Run, options: Options, judge: Judge) {
  const {
    runId,
    provider,
    modelRevision,
    rubric,
    pricing = null,
    budget,
  } = config.parse(options);
  if (runId === source.runId || source.evaluator.id !== "exact-json")
    throw Error("Expected a distinct run ID and original predictions");
  const pinned = {
    provider,
    modelRevision,
    rubric,
    pricing,
    ...(budget && { budget }),
  };
  let allowance;
  if (budget) {
    if (!pricing) throw Error("Budget requires pricing");
    const reserve =
      budget.maxInputTokens * pricing.inputMicros +
      budget.maxOutputTokens * pricing.outputMicros;
    if (!Number.isSafeInteger(reserve)) throw Error("Unsafe reservation");
    allowance = { ...budget, reserve, uncertain: false };
  }
  const version = createHash("sha256")
    .update(canonical({ format: 1, ...pinned }))
    .digest("hex");
  const evaluator: JudgeDefinition = Object.freeze({
    id: "structured-judge",
    version,
    ...pinned,
  });
  const results = [];
  for (const result of source.results) {
    let score: 0 | 1 | null = null;
    let judgment: Judgment;
    let skipReason: Judgment["skipReason"];
    const status = result.status;
    if (status === "completed" && allowance) {
      if (allowance.uncertain) skipReason = "uncertain";
      else if (!allowance.maxCalls) skipReason = "calls";
      else if (allowance.maxMicros < allowance.reserve) skipReason = "cost";
      else {
        allowance.maxCalls--;
        allowance.maxMicros -= allowance.reserve;
      }
    }
    if (status !== "completed" || skipReason) {
      judgment = {
        ...empty,
        status: "skipped",
        skipReason: skipReason ?? "prediction",
        startedAt: null,
        finishedAt: null,
      };
      results.push(
        Object.freeze({ ...result, score, judgment: Object.freeze(judgment) }),
      );
      continue;
    }
    const startedAt = new Date().toISOString();
    try {
      const raw = await judge({
        input: result.item.input,
        reference: result.item.reference,
        prediction: result.output,
        rubric,
      });
      const { score: value, ...fields } = parseReply(raw, pricing);
      score = value;
      judgment = { ...fields, startedAt, finishedAt: new Date().toISOString() };
    } catch {
      judgment = {
        ...empty,
        status: "failed",
        startedAt,
        finishedAt: new Date().toISOString(),
      };
    }
    if (allowance) {
      if (
        judgment.costMicros === null ||
        judgment.usage!.inputTokens > allowance.maxInputTokens ||
        judgment.usage!.outputTokens > allowance.maxOutputTokens
      ) {
        allowance.uncertain = true;
      } else allowance.maxMicros += allowance.reserve - judgment.costMicros;
    }
    results.push(
      Object.freeze({ ...result, score, judgment: Object.freeze(judgment) }),
    );
  }
  return Object.freeze({
    ...source,
    sourceRunId: source.runId,
    runId,
    evaluator,
    results: Object.freeze(results),
  }) satisfies Run;
}
