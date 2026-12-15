import { judgeRun } from "./domain/judge.js";
import {
  provider,
  modelRevision,
  maxInputTokens,
  maxOutputTokens,
  openAIJudge,
} from "./openai.js";

type Options = Parameters<typeof judgeRun>[1];

export function gradeSynthetic(
  run: Parameters<typeof judgeRun>[0],
  options: Pick<Options, "runId" | "rubric"> & {
    pricing: NonNullable<Options["pricing"]>;
    maxCalls: number;
    maxMicros: number;
  },
  transport: Parameters<typeof openAIJudge>[0],
) {
  const { runId, rubric, pricing, maxCalls, maxMicros } = options;
  return judgeRun(
    run,
    {
      runId,
      rubric,
      pricing,
      provider,
      modelRevision,
      budget: { maxCalls, maxMicros, maxInputTokens, maxOutputTokens },
    },
    openAIJudge(transport),
  );
}
