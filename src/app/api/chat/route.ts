import { createUIMessageStreamResponse, toUIMessageStream, type UIMessage } from "ai";
import { z } from "zod";
import { getGenieModel } from "@/server/agent/models";
import { runGenie } from "@/server/agent/genie";
import { getDb } from "@/server/db/client";
import { limitRate } from "@/server/domain/rate-limit";
import { respond } from "@/server/http/respond";
import { readJson, requireDiner } from "@/server/http/session";
import { log } from "@/server/observability/log";

export const maxDuration = 60;

const MAX_TEXT = 1000;
const part = z.looseObject({ type: z.string().max(40) });
/** Only the shape is checked. What a message claims has no power: rules are checked by the tools, against the database. */
const body = z.object({
  messages: z
    .array(z.object({ id: z.string().max(100), role: z.enum(["user", "assistant"]), parts: z.array(part).max(80) }))
    .min(1)
    .max(200)
    .refine((all) => all.at(-1)?.role === "user", "must end with the user's message")
    .refine((all) => (all.at(-1)?.parts ?? []).every((p) => typeof p.text !== "string" || p.text.length <= MAX_TEXT), `messages can have at most ${MAX_TEXT} characters`),
});

export async function POST(request: Request) {
  let stream: Response | undefined;
  const refused = await respond("POST /api/chat", async () => {
    const now = new Date();
    const db = getDb();
    const diner = await requireDiner(request, db, now);
    const model = getGenieModel();
    const { messages } = await readJson(request, body);
    await limitRate(db, "chat-minute", diner.userId, now);
    await limitRate(db, "chat-day", diner.userId, now);
    const models: string[] = [];
    const result = await runGenie(db, diner, messages as unknown as UIMessage[], model, now, request.signal);
    stream = createUIMessageStreamResponse({
      headers: { "Cache-Control": "no-store" },
      stream: toUIMessageStream({
        stream: result.stream,
        sendReasoning: false,
        // For the evals: what this answer took. Nothing secret, and the page ignores it.
        messageMetadata: ({ part }) => {
          if (part.type === "finish-step") models.push(part.response.modelId);
          if (part.type === "finish") return { models, inputTokens: part.totalUsage.inputTokens, outputTokens: part.totalUsage.outputTokens };
        },
        // The real reason goes to our log. A model provider's error text can contain account details.
        onError: (error) => {
          log("error", "genie.failed", { error });
          return "Genie is very busy right now. Nothing was ordered by this message. Please try again in a moment.";
        },
      }),
    });
  });
  return stream ?? refused;
}
