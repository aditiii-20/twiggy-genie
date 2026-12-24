import type { LanguageModelV4, LanguageModelV4CallOptions, LanguageModelV4StreamPart } from "@ai-sdk/provider";

export type Move = { say: string } | { call: string; args?: object } | { fail: unknown } | { hang: true };

const usage = { inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined }, outputTokens: { total: 1, text: 1, reasoning: undefined } };

/** A model that does exactly what a test tells it to, good or bad, and remembers what it was given. */
export function scripted(moves: Move[], modelId = "scripted") {
  const seen: LanguageModelV4CallOptions[] = [];
  const model: LanguageModelV4 = {
    specificationVersion: "v4",
    provider: "test",
    modelId,
    supportedUrls: {},
    doGenerate: () => Promise.reject(new Error("not used")),
    async doStream(options) {
      seen.push(options);
      const move = moves[seen.length - 1] ?? { say: "Done." };
      if ("fail" in move) throw move.fail;
      const parts: LanguageModelV4StreamPart[] = [{ type: "stream-start", warnings: [] }];
      if ("say" in move) parts.push({ type: "text-start", id: "t" }, { type: "text-delta", id: "t", delta: move.say }, { type: "text-end", id: "t" });
      if ("call" in move) parts.push({ type: "tool-call", toolCallId: `call-${seen.length}-${Math.random()}`, toolName: move.call, input: JSON.stringify(move.args ?? {}) });
      parts.push({ type: "finish", finishReason: { unified: "call" in move ? "tool-calls" : "stop", raw: undefined }, usage });
      return {
        stream: new ReadableStream({
          start(out) {
            if ("hang" in move) {
              out.enqueue(parts[0]!);
              options.abortSignal?.addEventListener("abort", () => out.error(options.abortSignal!.reason));
              return;
            }
            parts.forEach((p) => out.enqueue(p));
            out.close();
          },
        }),
      };
    },
  };
  return { model, seen, tools: (i = seen.length - 1) => (seen[i]!.tools ?? []).map((t) => t.name).sort() };
}
