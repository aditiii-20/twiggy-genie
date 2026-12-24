import "server-only";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { accessTokens, cities, users } from "@/server/db/schema";
import type { OpeningHours } from "@/server/domain/catalog/availability";
import type { Position } from "@/server/domain/catalog/delivery";
import type { DietaryNeeds } from "@/server/domain/catalog/safety";
import { resolveCity } from "@/server/domain/catalog/search";
import { resolveAllergens, type Diet } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";

/** Who is asking. Built only from a verified token, never from request input. */
export interface Diner {
  userId: string;
  city: string;
  position: Position;
  needs: DietaryNeeds;
  budget: number | null;
  judging: boolean;
}

export interface Profile {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number | null;
}

/** The only thing judging mode changes. Every other rule reads the same Diner either way. */
export const openingHoursFor = (diner: Diner): OpeningHours => (diner.judging ? "waived" : "enforced");

const TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000;
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const judgeKeyHash = (key: string) => sha256(`judge-key:${key}`);
const sameHash = (a: string, b: string) => timingSafeEqual(Buffer.from(a), Buffer.from(b)); // equal lengths: both are hex SHA-256

/**
 * Creates a fresh user with this profile, and a token for it.
 * No key gives an ordinary customer. The right key gives judging access. A wrong key is an
 * error, not a quiet downgrade, so a judge with a typo finds out at once.
 */
export async function issueToken(db: Database, profile: Profile, offeredKey: string | null, configuredKey: string | undefined, now: Date) {
  let keyHash: string | null = null;
  if (offeredKey !== null) {
    keyHash = judgeKeyHash(offeredKey);
    // The same answer whether the key is wrong or judging mode is off.
    if (!configuredKey || !sameHash(keyHash, judgeKeyHash(configuredKey))) throw new DomainError("JUDGE_KEY_REJECTED", "That judge key isn't valid.");
  }

  const city = await resolveCity(db, profile.city);
  const token = `twg_${randomBytes(32).toString("base64url")}`;
  await db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ ...profile, city: city.name }).returning({ id: users.id });
    await tx.insert(accessTokens).values({
      tokenHash: sha256(token),
      userId: user!.id,
      judgeKeyHash: keyHash,
      expiresAt: new Date(now.getTime() + TOKEN_LIFETIME_MS),
    });
  });
  return { token, judging: keyHash !== null };
}

export async function authenticate(db: Database, token: string, configuredKey: string | undefined, now: Date): Promise<Diner> {
  const [row] = await db
    .select({ user: users, city: cities, keyHash: accessTokens.judgeKeyHash })
    .from(accessTokens)
    .innerJoin(users, eq(users.id, accessTokens.userId))
    .innerJoin(cities, eq(cities.name, users.city))
    .where(and(eq(accessTokens.tokenHash, sha256(token)), gt(accessTokens.expiresAt, now)));

  // Checked on every request, so rotating or removing the key ends judging tokens already issued.
  const keyIsCurrent = row?.keyHash == null || (configuredKey !== undefined && sameHash(row.keyHash, judgeKeyHash(configuredKey)));
  if (!row || !keyIsCurrent) throw new DomainError("UNAUTHENTICATED", "That token isn't valid, or has expired.");

  const { user, city } = row;
  return {
    userId: user.id,
    city: city.name,
    position: { lat: city.centreLat, lng: city.centreLng },
    needs: { diet: user.diet, allergens: resolveAllergens(user.allergens) },
    budget: user.budget,
    judging: row.keyHash !== null,
  };
}
