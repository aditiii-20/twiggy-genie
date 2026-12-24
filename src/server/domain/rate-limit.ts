import "server-only";
import { createHash } from "node:crypto";
import { inArray, lt, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { rateLimits } from "@/server/db/schema";
import { DomainError } from "./errors";

const MINUTE = 60_000;

/** Loose enough for real use and for the challenge's tests, tight enough to make abuse slow. */
export const RATE_LIMITS = {
  /** Per address, for /api/eval/token with no key or a wrong one. The brief's 15 tasks use about 15. */
  "eval-token": { max: 60, windowMs: 10 * MINUTE },
  /** With the right key. Counted apart, so nobody can use up the judges' allowance. */
  "judge-token": { max: 300, windowMs: 10 * MINUTE },
  /** Per person, for every MCP message. Far more than a conversation needs; stops a runaway assistant. */
  mcp: { max: 120, windowMs: MINUTE },
  /** Searches and menus over REST: per person, or per address when signed out. */
  catalogue: { max: 120, windowMs: MINUTE },
  /** Genie, per person. Each message costs several model calls, and the model has a daily quota. */
  "chat-minute": { max: 12, windowMs: MINUTE },
  "chat-day": { max: 150, windowMs: 24 * 60 * MINUTE },
  /** Trying Genie without an account, per address. */
  demo: { max: 20, windowMs: 60 * MINUTE },
  register: { max: 10, windowMs: 60 * MINUTE },
  "login-address": { max: 30, windowMs: 10 * MINUTE },
  /** Per email, whichever address the guesses come from. */
  "login-email": { max: 10, windowMs: 10 * MINUTE },
} as const;

export type RateRule = keyof typeof RATE_LIMITS;

export class RateLimited extends DomainError {
  constructor(readonly retryAfterSeconds: number) {
    super("RATE_LIMITED", `Too many attempts. Try again in ${retryAfterSeconds} seconds.`, { retryAfterSeconds });
  }
}

/**
 * Counts one request and refuses it if there have been too many. Call it outside any
 * transaction: a rolled-back request must still count.
 */
export async function limitRate(db: Database, rule: RateRule, who: string, now: Date): Promise<void> {
  const { max, windowMs } = RATE_LIMITS[rule];
  // Hashed so that addresses and emails aren't kept in readable form.
  const key = `${rule}:${createHash("sha256").update(who).digest("hex")}`;
  const resetsAt = new Date(now.getTime() + windowMs);
  const expired = sql`${rateLimits.resetsAt} <= ${now.toISOString()}::timestamptz`;

  // One statement, so simultaneous requests can't both read the old count.
  const [row] = await db
    .insert(rateLimits)
    .values({ key, hits: 1, resetsAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        hits: sql`case when ${expired} then 1 else ${rateLimits.hits} + 1 end`,
        resetsAt: sql`case when ${expired} then excluded.resets_at else ${rateLimits.resetsAt} end`,
      },
    })
    .returning();

  if (row!.hits === 1) {
    // A new window is a rare, cheap moment to clear out old ones.
    const old = db.select({ key: rateLimits.key }).from(rateLimits).where(lt(rateLimits.resetsAt, now)).limit(500).for("update", { skipLocked: true });
    await db.delete(rateLimits).where(inArray(rateLimits.key, old));
  }
  if (row!.hits > max) throw new RateLimited(Math.max(1, Math.ceil((row!.resetsAt.getTime() - now.getTime()) / 1000)));
}
