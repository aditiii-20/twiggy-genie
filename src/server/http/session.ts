import "server-only";
import { z } from "zod";
import { getEnv } from "@/server/config/env";
import type { Database } from "@/server/db/client";
import { DomainError } from "@/server/domain/errors";
import { authenticate, type Diner } from "@/server/domain/identity/access";
import { limitRate } from "@/server/domain/rate-limit";
import { TOKEN_LIFETIME_MS } from "@/server/domain/identity/tokens";

const COOKIE = "twiggy_session";

/** HttpOnly: page scripts can't read it. Lax: other sites can't send it with a POST. */
export function sessionCookie(token: string): string {
  const secure = getEnv().NODE_ENV === "production" ? "; Secure" : "";
  const seconds = token === "" ? 0 : TOKEN_LIFETIME_MS.session / 1000;
  return `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure}`;
}

export function readSessionCookie(request: Request): string | null {
  const pairs = (request.headers.get("cookie") ?? "").split(";").map((c) => c.trim());
  return pairs.find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1) || null;
}

/** A second guard behind SameSite: a browser always says which site a POST came from. */
export function requireSameSite(request: Request): void {
  const origin = request.headers.get("origin");
  const fromElsewhere = origin !== null && (!URL.canParse(origin) || new URL(origin).host !== request.headers.get("host"));
  if (fromElsewhere || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new DomainError("CROSS_SITE_REQUEST", "This request came from another site.");
  }
}

/**
 * Who to count for rate limits. Vercel overwrites x-forwarded-for, so a caller can't fake it there.
 * Anywhere else it can be faked, so everyone shares one count.
 */
export const clientAddress = (request: Request): string => (getEnv().VERCEL ? (request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown") : "local");

export const limitCatalogue = (request: Request, db: Database, diner: Diner | null, now: Date) =>
  limitRate(db, "catalogue", diner?.userId ?? clientAddress(request), now);

/** null when no credentials were sent. Bad credentials are an error, never treated as anonymous. */
export async function optionalDiner(request: Request, db: Database, now: Date): Promise<Diner | null> {
  const { JUDGE_KEY, EVAL_HOURS_WAIVED_UNTIL } = getEnv();
  const header = request.headers.get("authorization");
  if (header !== null) {
    const token = /^Bearer ([\w-]{1,200})$/i.exec(header)?.[1];
    if (!token) throw new DomainError("UNAUTHENTICATED", "Send the token as: Authorization: Bearer <token>.");
    return authenticate(db, token, "bearer", JUDGE_KEY, now, EVAL_HOURS_WAIVED_UNTIL);
  }
  const session = readSessionCookie(request);
  if (session === null) return null;
  if (request.method !== "GET" && request.method !== "HEAD") requireSameSite(request);
  return authenticate(db, session, "cookie", JUDGE_KEY, now, EVAL_HOURS_WAIVED_UNTIL);
}

export async function requireDiner(request: Request, db: Database, now: Date): Promise<Diner> {
  const diner = await optionalDiner(request, db, now);
  if (!diner) throw new DomainError("UNAUTHENTICATED", "Sign in, or send a token: Authorization: Bearer <token>.");
  return diner;
}

/**
 * For the profile and for tokens. An assistant's token isn't enough: an assistant that has been
 * tricked must not be able to change an address, remove an allergy or give itself more access.
 */
export async function requireOwner(request: Request, db: Database, now: Date): Promise<Diner> {
  if (request.headers.has("authorization")) throw new DomainError("SESSION_REQUIRED", "Only the account owner can do this, signed in on the website.");
  return requireDiner(request, db, now);
}

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const body: unknown = await request.json().catch(() => {
    throw new DomainError("INVALID_INPUT", "The body must be valid JSON.");
  });
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  throw new DomainError("INVALID_INPUT", "The body is not valid.", result.error.issues.map((i) => ({ field: i.path.join(".") || undefined, problem: i.message })));
}

/** An id in the wrong format can't exist, so it gets the same answer as an unknown one. */
export function uuidOr(code: "TOKEN_NOT_FOUND" | "ORDER_NOT_FOUND", id: string): string {
  if (z.uuid().safeParse(id).success) return id;
  throw new DomainError(code, "There is nothing with that id.");
}
