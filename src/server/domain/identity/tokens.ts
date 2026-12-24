import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, desc, eq, gt } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { accessTokens } from "@/server/db/schema";
import { DomainError } from "@/server/domain/errors";

/** Fast hashing is right here, unlike for passwords: tokens are 256 random bits, so there is nothing to guess. */
export const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

const HOUR = 60 * 60 * 1000;
export const TOKEN_LIFETIME_MS = { session: 7 * 24 * HOUR, assistant: 30 * 24 * HOUR, eval: 24 * HOUR } as const;
type TokenKind = keyof typeof TOKEN_LIFETIME_MS;

/** The token is returned once. Only its hash is stored, so a leaked database can't be used to sign in. */
export async function createToken(
  db: Database,
  userId: string,
  kind: TokenKind,
  now: Date,
  extra: { label?: string; judgeKeyHash?: string | null } = {},
) {
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  const expiresAt = new Date(now.getTime() + TOKEN_LIFETIME_MS[kind]);
  const [row] = await db
    .insert(accessTokens)
    .values({ tokenHash: sha256(token), userId, kind, createdAt: now, expiresAt, ...extra })
    .returning({ id: accessTokens.id });
  return { id: row!.id, token, expiresAt };
}

export const endSession = (db: Database, token: string) =>
  db.delete(accessTokens).where(and(eq(accessTokens.tokenHash, sha256(token)), eq(accessTokens.kind, "session")));

const assistantTokensOf = (userId: string) => and(eq(accessTokens.userId, userId), eq(accessTokens.kind, "assistant"));

export const listAssistantTokens = (db: Database, userId: string, now: Date) =>
  db
    .select({ id: accessTokens.id, label: accessTokens.label, createdAt: accessTokens.createdAt, expiresAt: accessTokens.expiresAt })
    .from(accessTokens)
    .where(and(assistantTokensOf(userId), gt(accessTokens.expiresAt, now)))
    .orderBy(desc(accessTokens.createdAt));

export async function revokeAssistantToken(db: Database, userId: string, id: string): Promise<void> {
  const gone = await db.delete(accessTokens).where(and(assistantTokensOf(userId), eq(accessTokens.id, id))).returning({ id: accessTokens.id });
  if (gone.length === 0) throw new DomainError("TOKEN_NOT_FOUND", "There is no such token.");
}
