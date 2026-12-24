import { z } from "zod";
import { getEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { DIETS } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";
import { isJudgeKey, issueEvalToken } from "@/server/domain/identity/access";
import { limitRate } from "@/server/domain/rate-limit";
import { respond } from "@/server/http/respond";
import { clientAddress, readJson } from "@/server/http/session";
import { log } from "@/server/observability/log";

// The shape is fixed by the challenge brief. Unknown fields are ignored: nothing in the body can ask for judging access.
const profile = z.object({
  diet: z.enum(DIETS),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20),
  city: z.string().trim().min(1).max(100),
  budget: z.number().int().positive().max(1_000_000).nullish().transform((b) => b ?? null),
});

export function POST(request: Request) {
  return respond("POST /api/eval/token", async () => {
    const now = new Date();
    const offered = request.headers.get("x-judge-key");
    const { JUDGE_KEY } = getEnv();
    const rule = offered !== null && isJudgeKey(offered, JUDGE_KEY) ? "judge-token" : "eval-token";
    await limitRate(getDb(), rule, clientAddress(request), now);

    const input = await readJson(request, profile);
    try {
      const { token, judging } = await issueEvalToken(getDb(), input, offered, JUDGE_KEY, now);
      if (judging) log("info", "judging.token_issued");
      return judging ? { token, mode: "judging" } : { token };
    } catch (error) {
      if (error instanceof DomainError && error.code === "JUDGE_KEY_REJECTED") log("warn", "judging.key_rejected");
      throw error;
    }
  });
}
