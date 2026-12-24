import "server-only";
import { z } from "zod";
import type { CatalogFilters } from "@/server/domain/catalog/search";
import type { DietaryNeeds } from "@/server/domain/catalog/safety";
import { DIETS, resolveAllergens, VEG_TYPES } from "@/server/domain/catalog/vocabulary";
import { DomainError } from "@/server/domain/errors";

const text = z.string().trim().min(1).max(100);
const whole = (lowest: number, highest: number) =>
  z.string().regex(/^\d+$/, "must be a whole number").transform(Number).pipe(z.number().min(lowest).max(highest));
const decimal = (lowest: number, highest: number) =>
  z.string().regex(/^-?\d+(\.\d+)?$/, "must be a number").transform(Number).pipe(z.number().min(lowest).max(highest));

const needsShape = {
  diet: z.enum(DIETS).optional(),
  allergens: z
    .string()
    .transform((s) => s.split(",").map((a) => a.trim()))
    .pipe(z.array(z.string().min(1, "has an empty entry").max(40)).max(20))
    .optional(),
};

const filterShape = {
  ...needsShape,
  city: text,
  lat: decimal(-90, 90).optional(),
  lng: decimal(-180, 180).optional(),
  dish: text.optional(),
  restaurant: text.optional(),
  cuisine: text.optional(),
  veg_type: z.enum(VEG_TYPES).optional(),
  min_spice: whole(0, 5).optional(),
  max_spice: whole(0, 5).optional(),
  min_rating: decimal(0, 5).optional(),
  max_price: whole(1, 1_000_000).optional(),
  max_eta: whole(1, 1_440).optional(),
  include_closed: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  limit: whole(1, 50).default(20),
  offset: whole(0, 100_000).default(0),
};

const bothOrNeither = (q: { lat?: number; lng?: number }) => (q.lat === undefined) === (q.lng === undefined);

// strictObject matters for safety: a typo such as "alergens=peanut" must be an error,
// not a search that silently ignores the allergy.
const needsQuery = z.strictObject(needsShape);
const restaurantQuery = z.strictObject(filterShape).refine(bothOrNeither, { path: ["lat"], error: "lat and lng go together" });
const dishQuery = z
  .strictObject({ ...filterShape, sort: z.enum(["rating", "price", "eta"]).default("rating") })
  .refine(bothOrNeither, { path: ["lat"], error: "lat and lng go together" });

function parse<T>(schema: z.ZodType<T>, params: URLSearchParams): T {
  const raw: Record<string, string> = {};
  for (const key of new Set(params.keys())) {
    const values = params.getAll(key);
    if (values.length > 1 && key !== "allergens") throw new DomainError("INVALID_INPUT", `"${key}" was given more than once.`);
    raw[key] = values.join(",");
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  throw new DomainError(
    "INVALID_INPUT",
    "Some search options are not valid.",
    result.error.issues.map((i) => ({ field: i.path.join(".") || undefined, problem: i.message })),
  );
}

type NeedsInput = z.output<typeof needsQuery>;
const toNeeds = (q: NeedsInput): DietaryNeeds => ({ diet: q.diet ?? null, allergens: resolveAllergens(q.allergens ?? []) });

function toFilters(q: z.output<typeof restaurantQuery>): CatalogFilters {
  return {
    city: q.city,
    position: q.lat === undefined || q.lng === undefined ? undefined : { lat: q.lat, lng: q.lng },
    needs: toNeeds(q),
    dish: q.dish,
    restaurant: q.restaurant,
    cuisine: q.cuisine,
    vegType: q.veg_type,
    minSpice: q.min_spice,
    maxSpice: q.max_spice,
    minRating: q.min_rating,
    maxPrice: q.max_price,
    maxEta: q.max_eta,
    includeClosed: q.include_closed,
  };
}

export const parseNeeds = (params: URLSearchParams) => toNeeds(parse(needsQuery, params));

export function parseRestaurantSearch(params: URLSearchParams) {
  const q = parse(restaurantQuery, params);
  return { filters: toFilters(q), page: { limit: q.limit, offset: q.offset } };
}

export function parseDishSearch(params: URLSearchParams) {
  const { sort, ...q } = parse(dishQuery, params);
  return { filters: toFilters(q), page: { limit: q.limit, offset: q.offset, sort } };
}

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
