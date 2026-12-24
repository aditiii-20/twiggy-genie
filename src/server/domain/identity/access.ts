import "server-only";
import { timingSafeEqual } from "node:crypto";
import { and, eq, gt, ne } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { accessTokens, cities, users } from "@/server/db/schema";
import type { OpeningHours } from "@/server/domain/catalog/availability";
import type { Position } from "@/server/domain/catalog/delivery";
import type { DietaryNeeds } from "@/server/domain/catalog/safety";
import { resolveCity } from "@/server/domain/catalog/search";
import { resolveAllergens, type Diet } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";
import { createToken, sha256 } from "./tokens";

/** Who is asking. Built only from a verified token, never from request input. */
export interface Diner {
  userId: string;
  city: string;
  /** Only ever from the profile: no request can redirect a delivery. */
  address: string | null;
  position: Position;
  needs: DietaryNeeds;
  budget: number | null;
  /** Trying the site without an account. Their orders move faster, so that they can see one arrive. */
  demo: boolean;
  /** Test access: a judging token, or a test account while the owner has opened the hours. */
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

const judgeKeyHash = (key: string) => sha256(`judge-key:${key}`);
const sameHash = (a: string, b: string) => timingSafeEqual(Buffer.from(a), Buffer.from(b)); // equal lengths: both are hex SHA-256

export const isJudgeKey = (offered: string, configured: string | undefined) =>
  configured !== undefined && sameHash(judgeKeyHash(offered), judgeKeyHash(configured));

/**
 * Creates a fresh user with this profile, and a token for it.
 * No key gives an ordinary customer. The right key gives judging access. A wrong key is an
 * error, not a quiet downgrade, so a judge with a typo finds out at once.
 */
export async function issueEvalToken(db: Database, profile: Profile, offeredKey: string | null, configuredKey: string | undefined, now: Date) {
  // The same answer whether the key is wrong or judging mode is off.
  if (offeredKey !== null && !isJudgeKey(offeredKey, configuredKey)) throw new DomainError("JUDGE_KEY_REJECTED", "That judge key isn't valid.");

  const city = await resolveCity(db, profile.city);
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ ...profile, city: city.name }).returning({ id: users.id });
    const { token } = await createToken(tx, user!.id, "eval", now, { judgeKeyHash: offeredKey === null ? null : judgeKeyHash(offeredKey) });
    return { token, judging: offeredKey !== null };
  });
}

/**
 * Cookies carry sessions and nothing else; bearer headers carry every other kind. So a token
 * handed to an AI assistant can never be used as a login, or the other way round.
 */
export async function authenticate(db: Database, token: string, via: "cookie" | "bearer", configuredKey: string | undefined, now: Date, evalHoursWaivedUntil?: Date): Promise<Diner> {
  const [row] = await db
    .select({ user: users, city: cities, kind: accessTokens.kind, keyHash: accessTokens.judgeKeyHash })
    .from(accessTokens)
    .innerJoin(users, eq(users.id, accessTokens.userId))
    .innerJoin(cities, eq(cities.name, users.city))
    .where(
      and(
        eq(accessTokens.tokenHash, sha256(token)),
        gt(accessTokens.expiresAt, now),
        via === "cookie" ? eq(accessTokens.kind, "session") : ne(accessTokens.kind, "session"),
      ),
    );

  // Checked on every request, so rotating or removing the key ends judging tokens already issued.
  const keyIsCurrent = row?.keyHash == null || (configuredKey !== undefined && sameHash(row.keyHash, judgeKeyHash(configuredKey)));
  if (!row || !keyIsCurrent) throw new DomainError("UNAUTHENTICATED", "You aren't signed in, or your access has expired.");

  // The owner can open the hours to test accounts until a set date. Compared on every request, so it
  // ends on time by itself. Only the "eval" kind: no registered person has such a token.
  const testWindowOpen = row.kind === "eval" && evalHoursWaivedUntil !== undefined && now < evalHoursWaivedUntil;

  const { user, city } = row;
  return {
    userId: user.id,
    city: city.name,
    address: user.address,
    position: { lat: user.lat ?? city.centreLat, lng: user.lng ?? city.centreLng },
    needs: { diet: user.diet, allergens: resolveAllergens(user.allergens) },
    budget: user.budget,
    demo: row.kind === "session" && user.email === null,
    judging: row.keyHash !== null || testWindowOpen,
  };
}
