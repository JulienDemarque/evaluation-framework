import { expect, it, vi } from "vitest";
import { openAIJudge } from "./openai.js";

const task = {
  rubric: { id: "match", version: "1", text: "Check equality." },
  input: "2+2",
  reference: 4,
  prediction: 4,
};
const judgment = { score: 1, rationale: "equal" };
const tokens = { prompt_tokens: 10, completion_tokens: 4 };
const usage = { inputTokens: 10, outputTokens: 4 };

function response(
  content: string | null,
  finish_reason = "stop",
  usage?: unknown,
) {
  return Response.json({
    choices: [
      { index: 0, message: { role: "assistant", content }, finish_reason },
    ],
    usage,
  });
}

it("uses only the supplied transport with pinned chat parameters", async () => {
  const transport = vi.fn(async () =>
    response(JSON.stringify(judgment), "stop", tokens),
  );
  const result = await openAIJudge(transport)(task);
  expect(result).toEqual({ judgment, usage });
  expect(transport).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      model: "gpt-4o-mini-2024-07-18",
      max_tokens: 1024,
      messages: [
        { role: "system", content: JSON.stringify(task.rubric) },
        {
          role: "user",
          content: JSON.stringify({
            input: "2+2",
            reference: 4,
            prediction: 4,
          }),
        },
      ],
      response_format: expect.objectContaining({
        type: "json_schema",
        json_schema: expect.objectContaining({ strict: true }),
      }),
    }),
  );
});

it.each([
  ["{", "stop"],
  [null, "stop"],
  [JSON.stringify(judgment), "length"],
] as const)("retains usage on unusable replies %s", async (content, reason) => {
  expect(
    await openAIJudge(async () => response(content, reason, tokens))(task),
  ).toEqual({ judgment: null, usage });
});

it("does not manufacture free tokens", async () => {
  const content = JSON.stringify(judgment);
  expect(await openAIJudge(async () => response(content))(task)).toEqual({
    judgment,
    usage: undefined,
  });
  expect(
    await openAIJudge(async () =>
      response(content, "stop", { prompt_tokens: 10 }),
    )(task),
  ).toStrictEqual({
    judgment,
    usage: { inputTokens: 10, outputTokens: undefined },
  });
});

it("stops waiting for a stalled transport", async () => {
  const controller = new AbortController();
  const timer = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(controller.signal);
  try {
    const result = openAIJudge(async () => {
      controller.abort();
      return new Promise<Response>(() => {});
    })(task);
    await expect(result).rejects.toThrow("Judge timed out");
    expect(timer).toHaveBeenCalledWith(30000);
  } finally {
    timer.mockRestore();
  }
});
