import "server-only";
import { eq } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { users } from "@/server/db/schema";
import { resolveCity } from "@/server/domain/catalog/search";
import { resolveAllergens } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";
import type { Profile } from "./access";
import { hashPassword, verifyPassword } from "./passwords";
import { createToken } from "./tokens";

export interface AccountProfile extends Profile {
  address: string;
  position: { lat: number; lng: number } | null;
}

export const normaliseEmail = (email: string) => email.trim().toLowerCase();

const toColumns = ({ position, ...profile }: AccountProfile) => ({ ...profile, lat: position?.lat ?? null, lng: position?.lng ?? null });

export async function register(db: Database, email: string, password: string, profile: AccountProfile, now: Date) {
  const city = await resolveCity(db, profile.city);
  const passwordHash = await hashPassword(password); // slow on purpose, so not inside the transaction
  return db.transaction(async (tx) => {
    // The unique index decides, not a check beforehand: two people can press "sign up" at once.
    const [user] = await tx
      .insert(users)
      .values({ ...toColumns(profile), city: city.name, email: normaliseEmail(email), passwordHash })
      .onConflictDoNothing({ target: users.email })
      .returning({ id: users.id });
    if (!user) throw new DomainError("EMAIL_TAKEN", "That email already has an account. Log in instead.");
    return { userId: user.id, ...(await createToken(tx, user.id, "session", now)) };
  });
}

/** For trying Genie without signing up: a real, separate person with no email, so nobody can log in as them. */
export async function startDemo(db: Database, profile: Profile, now: Date) {
  const city = await resolveCity(db, profile.city);
  return db.transaction(async (tx) => {
    const [user] = await tx.insert(users).values({ ...profile, city: city.name, address: `Demo address, ${city.name}` }).returning({ id: users.id });
    return { userId: user!.id, ...(await createToken(tx, user!.id, "session", now)) };
  });
}

export async function logIn(db: Database, email: string, password: string, now: Date) {
  const [user] = await db.select({ id: users.id, passwordHash: users.passwordHash }).from(users).where(eq(users.email, normaliseEmail(email)));
  const correct = await verifyPassword(password, user?.passwordHash ?? null);
  // One message for both cases, so it doesn't say which emails exist.
  if (!user || !correct) throw new DomainError("LOGIN_FAILED", "Wrong email or password.");
  return { userId: user.id, ...(await createToken(db, user.id, "session", now)) };
}

export async function getProfile(db: Pick<Database, "select">, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new DomainError("UNAUTHENTICATED", "This account no longer exists.");
  const { email, city, address, lat, lng, diet, allergens, budget } = user;
  return {
    email,
    city,
    address,
    position: lat === null || lng === null ? null : { lat, lng },
    diet,
    allergens,
    /** Allergies we hold no data on. While there are any, no dish can be ordered. */
    untrackedAllergens: resolveAllergens(allergens).untracked,
    budget,
  };
}

export async function updateProfile(db: Database, userId: string, changes: Partial<AccountProfile>) {
  if (changes.city !== undefined && changes.address === undefined) {
    throw new DomainError("INVALID_INPUT", "A new city needs a new address.");
  }
  const { position, ...rest } = changes;
  if (rest.city !== undefined) rest.city = (await resolveCity(db, rest.city)).name;
  // The old map position no longer belongs to a new address.
  const moved = position !== undefined || rest.address !== undefined;
  const values = { ...rest, ...(moved ? { lat: position?.lat ?? null, lng: position?.lng ?? null } : {}) };
  if (Object.keys(values).length > 0) await db.update(users).set(values).where(eq(users.id, userId));
  return getProfile(db, userId);
}
