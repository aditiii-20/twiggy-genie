import "server-only";
import { and, eq, inArray, notExists, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { dishAllergens, dishes } from "@/server/db/schema";
import type { AllergenRequest, Diet } from "./vocabulary";

export interface DietaryNeeds {
  /** null means "no diet given", which is not the same as "eats everything". */
  diet: Diet | null;
  allergens: AllergenRequest;
}

function dietAllows(diet: Diet): SQL {
  switch (diet) {
    case "jain":
      return and(eq(dishes.vegType, "veg"), eq(dishes.jainFriendly, true))!;
    case "veg":
      return eq(dishes.vegType, "veg");
    case "eggetarian":
      return inArray(dishes.vegType, ["veg", "egg"]);
    case "nonveg":
      return sql`true`;
  }
}

/**
 * The single definition of "this person may eat this dish", as a SQL condition.
 * Search, menus and (next) add_to_cart all use it, so the rule can't drift between them.
 *
 * Allergens fail closed: a dish is allowed only if its allergens were declared AND none match.
 * If someone avoids an allergen we don't track, no dish qualifies.
 */
export function isSafeFor(db: Database, needs: DietaryNeeds): SQL {
  const conditions: SQL[] = [];
  if (needs.diet) conditions.push(dietAllows(needs.diet));

  const { tracked, untracked } = needs.allergens;
  if (untracked.length > 0) return sql`false`;
  if (tracked.length > 0) {
    conditions.push(
      eq(dishes.allergensDeclared, true),
      notExists(
        db
          .select({ one: sql`1` })
          .from(dishAllergens)
          .where(and(eq(dishAllergens.dishId, dishes.id), inArray(dishAllergens.allergen, tracked))),
      ),
    );
  }
  return and(...conditions) ?? sql`true`;
}
