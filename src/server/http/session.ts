import "server-only";
import { z } from "zod";
import { getEnv } from "@/server/config/env";
import type { Database } from "@/server/db/client";
import type { CatalogFilters } from "@/server/domain/catalog/search";
import type { DietaryNeeds } from "@/server/domain/catalog/safety";
import { resolveAllergens } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";
import { authenticate, openingHoursFor, type Diner } from "@/server/domain/identity/access";

/** null when no credentials were sent. Bad credentials are an error, never treated as anonymous. */
export async function optionalDiner(request: Request, db: Database, now: Date): Promise<Diner | null> {
  const header = request.headers.get("authorization");
  if (header === null) return null;
  const token = /^Bearer ([\w-]{1,200})$/i.exec(header)?.[1];
  if (!token) throw new DomainError("UNAUTHENTICATED", "Send the token as: Authorization: Bearer <token>.");
  return authenticate(db, token, getEnv().JUDGE_KEY, now);
}

export async function requireDiner(request: Request, db: Database, now: Date): Promise<Diner> {
  const diner = await optionalDiner(request, db, now);
  if (!diner) throw new DomainError("UNAUTHENTICATED", "This needs a token: Authorization: Bearer <token>.");
  return diner;
}

/** A signed-in person's profile always applies. A request can add allergies, never remove any. */
export function needsFor(diner: Diner | null, asked: DietaryNeeds): DietaryNeeds {
  if (!diner) return asked;
  if (asked.diet) throw new DomainError("INVALID_INPUT", "Your diet comes from your profile. Use veg_type to narrow a search.");
  const { allergens } = diner.needs;
  const all = [...allergens.tracked, ...allergens.untracked, ...asked.allergens.tracked, ...asked.allergens.untracked];
  return { diet: diner.needs.diet, allergens: resolveAllergens(all) };
}

export const filtersFor = (diner: Diner | null, filters: CatalogFilters): CatalogFilters => ({
  ...filters,
  needs: needsFor(diner, filters.needs),
  openingHours: diner ? openingHoursFor(diner) : "enforced",
});

/** Shown on every response where judging mode applies, so it is never silent. */
export const judgingNotices = (diner: Diner | null) =>
  diner?.judging
    ? [{ code: "JUDGING_MODE", message: "Test access: opening hours don't block orders. takingOrders and closedReason still show each restaurant's real status." }]
    : [];

export async function readJson<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  const body: unknown = await request.json().catch(() => {
    throw new DomainError("INVALID_INPUT", "The body must be valid JSON.");
  });
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  throw new DomainError("INVALID_INPUT", "The body is not valid.", result.error.issues.map((i) => ({ field: i.path.join(".") || undefined, problem: i.message })));
}
