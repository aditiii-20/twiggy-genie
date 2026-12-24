import "server-only";
import type { DietaryNeeds } from "@/server/domain/catalog/safety";
import type { CatalogFilters } from "@/server/domain/catalog/search";
import { resolveAllergens } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";
import { openingHoursFor, type Diner } from "./access";

// How a person's profile applies to what they ask for. REST and MCP share it, so they can't differ.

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
    ? [{ code: "JUDGING_MODE", message: "Test access: this user can order now, also from restaurants that are outside their opening hours. Don't tell them a restaurant is closed if can_order_now is true." }]
    : [];

/** Echoes the safety rules that were applied, and explains an empty result. */
export function describe({ diet, allergens }: DietaryNeeds, matchesClosedNow = 0, extra: readonly { code: string; message: string }[] = []) {
  const { tracked, untracked } = allergens;
  return {
    applied: { diet, avoidedAllergens: tracked },
    notices: [
      ...extra,
      ...(untracked.length === 0 ? [] : [
        { code: "ALLERGEN_NOT_TRACKED", allergens: untracked, message: `We have no data on ${untracked.join(", ")}, so no dish can be shown as safe.` },
      ]),
      ...(matchesClosedNow === 0 ? [] : [
        { code: "RESTAURANTS_CLOSED", dishes: matchesClosedNow, message: `${matchesClosedNow} dishes match, but their restaurants are closed now. Use include_closed=true to see them.` },
      ]),
    ],
  };
}
