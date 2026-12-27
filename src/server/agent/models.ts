import "server-only";
import { createGoogle } from "@ai-sdk/google";
import type { LanguageModelV4, LanguageModelV4StreamPart } from "@ai-sdk/provider";
import { getEnv } from "@/server/config/env";
import { DomainError } from "@/server/domain/errors";
import { log } from "@/server/observability/log";

const FIRST_ANSWER_MS = 12_000;
const REST_MS = 60_000;
/** Short overloads pass in seconds, so every model gets a second chance. */
const PAUSE_MS = 2_500;
/** No new try after this long: the whole answer has to fit in the 60 seconds a request may take. */
const GIVE_UP_MS = 25_000;
/** Models that failed a moment ago, and until when to leave them alone. Shared by requests in this process. */
const resting = new Map<string, number>();

const reason = (error: unknown): string => {
  const { statusCode, name } = error as { statusCode?: number; name?: string };
  return statusCode ? String(statusCode) : (name ?? "error");
};

/** Waits until the model really says something, so an overloaded one fails while we can still switch. */
async function startStream(model: LanguageModelV4, options: Parameters<LanguageModelV4["doStream"]>[0], waitMs: number) {
  const slow = new AbortController();
  const timer = setTimeout(() => slow.abort(new DOMException("no answer in time", "TimeoutError")), waitMs);
  const abortSignal = options.abortSignal ? AbortSignal.any([options.abortSignal, slow.signal]) : slow.signal;
  try {
    const result = await model.doStream({ ...options, abortSignal });
    const reader = result.stream.getReader();
    // Says which of the models answered, for the evals.
    const first: LanguageModelV4StreamPart[] = [{ type: "response-metadata", modelId: model.modelId }];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value.type === "error") throw value.error;
      first.push(value);
      if (value.type !== "stream-start" && value.type !== "response-metadata" && value.type !== "raw") break;
    }
    const stream = new ReadableStream<LanguageModelV4StreamPart>({
      start: (out) => first.forEach((part) => out.enqueue(part)),
      async pull(out) {
        const { done, value } = await reader.read();
        if (done) out.close();
        else out.enqueue(value);
      },
      cancel: (why) => reader.cancel(why),
    });
    return { ...result, stream };
  } finally {
    clearTimeout(timer);
  }
}

/** Looks like one model. Tries each in turn, twice. A failing one rests for a minute: it is still tried, but last. */
export function firstAvailable(models: readonly LanguageModelV4[], firstAnswerMs = FIRST_ANSWER_MS, pauseMs = PAUSE_MS): LanguageModelV4 {
  async function attempt<T>(signal: AbortSignal | undefined, run: (model: LanguageModelV4) => PromiseLike<T>): Promise<T> {
    const started = performance.now();
    const isResting = (m: LanguageModelV4) => (resting.get(m.modelId) ?? 0) > Date.now();
    const order = [...models.filter((m) => !isResting(m)), ...models.filter(isResting)];
    let failure: unknown;
    for (const [i, model] of [...order, ...order].entries()) {
      if (i === order.length) await new Promise((go) => setTimeout(go, pauseMs));
      if (i > 0 && performance.now() - started > GIVE_UP_MS) break;
      signal?.throwIfAborted();
      try {
        const answer = await run(model);
        resting.delete(model.modelId);
        return answer;
      } catch (error) {
        if (signal?.aborted) throw error; // the person left; nothing is wrong with the model
        failure = error;
        resting.set(model.modelId, Date.now() + REST_MS);
        log("warn", "genie.model_failed", { model: model.modelId, reason: reason(error) });
      }
    }
    throw failure;
  }
  return {
    specificationVersion: "v4",
    provider: "twiggy",
    modelId: models.map((m) => m.modelId).join(","),
    supportedUrls: {},
    doGenerate: (options) => attempt(options.abortSignal, (m) => m.doGenerate(options)),
    doStream: (options) => attempt(options.abortSignal, (m) => startStream(m, options, firstAnswerMs)),
  };
}

export function getGenieModel(): LanguageModelV4 {
  const { GOOGLE_GENERATIVE_AI_API_KEY: apiKey, GENIE_MODELS } = getEnv();
  if (!apiKey) throw new DomainError("GENIE_UNAVAILABLE", "Genie isn't available on this site yet.");
  const google = createGoogle({ apiKey });
  return firstAvailable(GENIE_MODELS.map((id) => google(id)));
}
