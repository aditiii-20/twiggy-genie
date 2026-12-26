import "server-only";
import { z } from "zod";

export const LOCAL_DATABASE_URL = "pglite:./.data/pg";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `pg` connects in plain text unless the URL asks for TLS. */
function sendsPasswordInClear(url: string): boolean {
  if (!URL.canParse(url)) return false; // a malformed URL fails on connect, with its own error
  const { hostname, searchParams } = new URL(url);
  return !LOCAL_HOSTS.has(hostname) && !["require", "verify-full"].includes(searchParams.get("sslmode") ?? "");
}

/** Long enough for any judging period. Stops a typo such as 2062 from waiving hours for good. */
const LONGEST_WAIVER_MS = 31 * 24 * 60 * 60 * 1000;

const schema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    DATABASE_URL: z
      .string()
      .regex(/^(postgres(ql)?:\/\/.+|pglite:.+)$/, "must start with postgresql:// or pglite:")
      .optional(),
    // Opens judging mode. Not set means judging mode doesn't exist on this deployment.
    JUDGE_KEY: z.string().min(32, "must be at least 32 random characters").optional(),
    /**
     * Until this moment, accounts from /api/eval/token may order outside opening hours. Registered
     * customers never can. Needs a full date, time and offset, so its end is never a guess.
     */
    EVAL_HOURS_WAIVED_UNTIL: z.iso
      .datetime({ offset: true, error: "must look like 2026-12-31T23:59:00+05:30" })
      .transform((text) => new Date(text))
      .refine((end) => end.getTime() - Date.now() <= LONGEST_WAIVER_MS, "must be at most 31 days from now")
      .optional(),
    /** Genie's model provider. Without it the chat says it is unavailable; everything else works. */
    GOOGLE_GENERATIVE_AI_API_KEY: z.string().min(20, "doesn't look like a key").optional(),
    /**
     * Tried in this order. The next one takes over when one is overloaded, slow or out of quota.
     * On the free tier the largest model rarely answers, so it comes last: see evals/README.md.
     */
    GENIE_MODELS: z
      .string()
      .default("gemini-3.5-flash-lite,gemini-3.1-flash-lite,gemini-4-helium")
      .transform((list) => list.split(",").map((m) => m.trim()).filter(Boolean))
      .refine((list) => list.length > 0, "needs at least one model"),
    /** How many times faster than real life orders move. Above 1, there is less time to cancel. */
    ORDER_SIMULATION_SPEED: z.coerce.number().min(1).max(60).default(1),
    VERCEL: z.string().optional(), // set by the platform
  })
  .superRefine((env, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: "custom", path: ["DATABASE_URL"], message });
    if (env.NODE_ENV !== "production") return;
    if (!env.DATABASE_URL) fail("is required in production");
    else if (env.DATABASE_URL.startsWith("pglite:")) {
      // Allowed for `npm start` on a laptop. On Vercel the disk is temporary: orders would vanish.
      if (env.VERCEL) fail("must be a real Postgres on Vercel, not pglite");
    } else if (sendsPasswordInClear(env.DATABASE_URL)) fail("must include sslmode=require for a remote host");
  })
  .transform((env) => ({ ...env, DATABASE_URL: env.DATABASE_URL ?? LOCAL_DATABASE_URL }));

export type Env = z.output<typeof schema>;

/** Pure so it can be tested. The message names variables but never prints their values. */
export function parseEnv(source: Record<string, string | undefined>): Env {
  // An empty line in a .env file means "not set".
  const cleaned = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== ""));
  const result = schema.safeParse(cleaned);
  if (!result.success) {
    const details = result.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ");
    throw new Error(`Invalid environment: ${details}`);
  }
  return result.data;
}

let cached: Env | undefined;

/** Read on first use, not at import, so `next build` works without runtime secrets. */
export function getEnv(): Env {
  return (cached ??= parseEnv(process.env));
}
