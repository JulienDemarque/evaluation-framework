import { createOpenAI } from "@ai-sdk/openai";
import type { Judge } from "./domain/judge.js";

// Bump the adapter version when changing prompts, schema or limits.
export const provider = "openai-chat-v1";
export const modelRevision = "gpt-4o-mini-2024-07-18";
export const maxInputTokens = 128000;
export const maxOutputTokens = 1024;

export function openAIJudge(
  transport: (payload: unknown) => Promise<Response>,
): Judge {
  const model = createOpenAI({
    apiKey: "synthetic",
    baseURL: "https://synthetic.invalid/v1",
    fetch: async (_, init) => {
      const payload: unknown = JSON.parse(String(init!.body));
      return transport(payload);
    },
  }).chat(modelRevision);

  return async ({ rubric, ...task }) => {
    const deadline = AbortSignal.timeout(30000);
    const reply = await Promise.race([
      new Promise<never>((_, reject) => {
        deadline.addEventListener(
          "abort",
          () => reject(Error("Judge timed out")),
          { once: true },
        );
      }),
      model.doGenerate({
        abortSignal: deadline,
        prompt: [
          { role: "system", content: JSON.stringify(rubric) },
          {
            role: "user",
            content: [{ type: "text", text: JSON.stringify(task) }],
          },
        ],
        maxOutputTokens,
        responseFormat: {
          type: "json",
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["score", "rationale"],
            properties: {
              score: { type: "integer", enum: [0, 1] },
              rationale: { type: "string" },
            },
          },
        },
      }),
    ]);
    // The SDK normalizes missing counts to zero. Keep incomplete reports
    // invalid so a partial usage record cannot release reserved funds.
    const raw = reply.usage.raw;
    const usage = raw && {
      inputTokens: raw.prompt_tokens,
      outputTokens: raw.completion_tokens,
    };
    const [part] = reply.content;
    if (reply.finishReason.unified === "stop" && part?.type === "text") {
      try {
        return { judgment: JSON.parse(part.text), usage };
      } catch {
        // Malformed output still consumes tokens.
      }
    }
    return { judgment: null, usage };
  };
}
