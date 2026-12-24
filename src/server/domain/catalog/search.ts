import "server-only";
import { and, asc, count, desc, eq, gte, ilike, inArray, lte, min, not, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { cities, cuisines, dishAllergens, dishes, restaurants } from "@/server/db/schema";
import { DomainError } from "@/server/domain/errors";
import { availabilityFields, canOrder, type OpeningHours } from "./availability";
import { distanceKm, etaMinutes, type Position } from "./delivery";
import { isSafeFor, type DietaryNeeds } from "./safety";
import type { Allergen, VegType } from "./vocabulary";

export interface DishFilters {
  dish?: string;
  vegType?: VegType;
  minSpice?: number;
  maxSpice?: number;
  maxPrice?: number;
}

export interface CatalogFilters extends DishFilters {
  city: string;
  /** The delivery address. Without it, the centre of the city is used. */
  position?: Position;
  /** Required on purpose: every caller has to say what the diner can't eat. */
  needs: DietaryNeeds;
  restaurant?: string;
  restaurantIds?: string[];
  cuisine?: string;
  minRating?: number;
  maxEta?: number;
  includeClosed?: boolean;
  /** Leave out for customers. */
  openingHours?: OpeningHours;
}

export interface Page {
  limit: number;
  offset: number;
}

export type DishSort = "rating" | "price" | "eta";

/** Every word must appear, in any order. "paneer biryanis" finds "Paneer Biryani (Large)". */
function containsWords(column: SQL | typeof dishes.name, text: string): SQL | undefined {
  const words = text.trim().split(/\s+/).map((w) => (w.length > 3 ? w.replace(/s$/i, "") : w));
  return and(...words.map((w) => ilike(column, `%${w.replace(/[\\%_]/g, "\\$&")}%`)));
}

export async function resolveCity(db: Database, name: string) {
  const [city] = await db.select().from(cities).where(sql`lower(${cities.name}) = lower(${name.trim()})`);
  if (city) return city;
  const known = await db.select({ name: cities.name }).from(cities).orderBy(cities.name);
  throw new DomainError("UNKNOWN_CITY", `Twiggy doesn't deliver in "${name}".`, { available: known.map((c) => c.name) });
}

async function resolveCuisine(db: Database, name: string): Promise<string> {
  const [cuisine] = await db.select().from(cuisines).where(sql`lower(${cuisines.name}) = lower(${name.trim()})`);
  if (cuisine) return cuisine.name;
  const known = await db.select().from(cuisines).orderBy(cuisines.name);
  throw new DomainError("UNKNOWN_CUISINE", `No cuisine is called "${name}".`, { available: known.map((c) => c.name) });
}

const matchesDish = (f: DishFilters): SQL | undefined =>
  and(
    f.dish ? containsWords(dishes.name, f.dish) : undefined,
    f.vegType ? eq(dishes.vegType, f.vegType) : undefined,
    f.minSpice === undefined ? undefined : gte(dishes.spiceLevel, f.minSpice),
    f.maxSpice === undefined ? undefined : lte(dishes.spiceLevel, f.maxSpice),
    f.maxPrice === undefined ? undefined : lte(dishes.price, f.maxPrice),
  );

/** Turns filters into one WHERE clause, shared by dish and restaurant search. */
async function plan(db: Database, f: CatalogFilters, now: Date) {
  const city = await resolveCity(db, f.city);
  const position = f.position ?? { lat: city.centreLat, lng: city.centreLng };
  const eta = etaMinutes(position);
  const where = and(
    eq(restaurants.city, city.name),
    isSafeFor(db, f.needs),
    f.includeClosed ? undefined : canOrder(now, f.openingHours ?? "enforced"),
    matchesDish(f),
    f.restaurantIds ? inArray(restaurants.id, f.restaurantIds) : undefined,
    f.restaurant ? containsWords(sql`${restaurants.name}`, f.restaurant) : undefined,
    f.cuisine ? eq(restaurants.cuisine, await resolveCuisine(db, f.cuisine)) : undefined,
    f.minRating === undefined ? undefined : gte(restaurants.rating, f.minRating),
    f.maxEta === undefined ? undefined : lte(eta, f.maxEta),
  );
  return { where, eta, position };
}

/** null means the allergens are unknown. It is never flattened into an empty list. */
const allergenList = sql<Allergen[] | null>`case when ${dishes.allergensDeclared} then coalesce(
  (select json_agg(${dishAllergens.allergen} order by ${dishAllergens.allergen}) from ${dishAllergens} where ${dishAllergens.dishId} = ${dishes.id}),
  '[]'::json) end`;

const dishFields = {
  id: dishes.id,
  name: dishes.name,
  vegType: dishes.vegType,
  jainFriendly: dishes.jainFriendly,
  spiceLevel: dishes.spiceLevel,
  allergens: allergenList,
  price: dishes.price,
  prepMinutes: dishes.prepMinutes,
  rating: dishes.rating,
};

const restaurantFields = { id: restaurants.id, name: restaurants.name, cuisine: restaurants.cuisine, rating: restaurants.rating };

/** When nothing is available, says how many dishes would match if their restaurants were open. */
async function countClosedMatches(db: Database, filters: CatalogFilters, found: number, now: Date): Promise<number> {
  if (found > 0 || filters.includeClosed) return 0;
  const { where } = await plan(db, { ...filters, includeClosed: true }, now);
  const [closed] = await db
    .select({ total: count() })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(where);
  return closed?.total ?? 0;
}

export async function searchDishes(db: Database, filters: CatalogFilters, page: Page & { sort: DishSort }, now: Date) {
  const { where, eta } = await plan(db, filters, now);
  const order = { rating: [desc(dishes.rating), asc(eta)], price: [asc(dishes.price)], eta: [asc(eta)] }[page.sort];
  const from = () => db.select({ total: count() }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city)).where(where);
  const items = await db
    .select({ ...dishFields, etaMinutes: eta, restaurant: { ...restaurantFields, ...availabilityFields(now, filters.openingHours) } })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(where)
    .orderBy(...order, asc(dishes.id)) // the id makes paging stable
    .limit(page.limit)
    .offset(page.offset);
  const [counted] = await from();
  const total = counted?.total ?? 0;
  return { total, items, matchesClosedNow: await countClosedMatches(db, filters, total, now) };
}

/** Restaurants with at least one dish that passes every filter. */
export async function searchRestaurants(db: Database, filters: CatalogFilters, page: Page, now: Date) {
  const { where, eta, position } = await plan(db, filters, now);
  const open = availabilityFields(now, filters.openingHours);
  const matches = db
    .select({
      ...restaurantFields,
      canOrderNow: open.canOrderNow.as("can_order_now"),
      takingOrders: open.takingOrders.as("taking_orders"),
      closedReason: open.closedReason.as("closed_reason"),
      opensAt: open.opensAt.as("opens_at_text"),
      closesAt: open.closesAt.as("closes_at_text"),
      distanceKm: sql<number>`round(${distanceKm(position)}::numeric, 1)::float8`.as("distance_km"),
      matchingDishes: count().as("matching_dishes"),
      cheapestMatch: min(dishes.price).as("cheapest_match"),
      fastestEtaMinutes: sql<number>`min(${eta})`.as("fastest_eta"),
    })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(where)
    .groupBy(restaurants.id, cities.name)
    .as("matches");
  const items = await db.select().from(matches).orderBy(desc(matches.rating), asc(matches.fastestEtaMinutes), asc(matches.id)).limit(page.limit).offset(page.offset);
  const [counted] = await db.select({ total: count() }).from(matches);
  const total = counted?.total ?? 0;
  return { total, items, matchesClosedNow: await countClosedMatches(db, filters, total, now) };
}

/** A restaurant's menu, limited to what this person may eat. Says how many dishes were left out. */
export async function getMenu(db: Database, restaurantId: string, needs: DietaryNeeds, now: Date, filters: DishFilters & { openingHours?: OpeningHours } = {}) {
  const [restaurant] = await db
    .select({ ...restaurantFields, city: restaurants.city, ...availabilityFields(now, filters.openingHours) })
    .from(restaurants)
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new DomainError("RESTAURANT_NOT_FOUND", `There is no restaurant ${restaurantId}.`);

  const safe = isSafeFor(db, needs);
  const inRestaurant = eq(dishes.restaurantId, restaurantId);
  const items = await db
    .select(dishFields)
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(and(inRestaurant, safe, matchesDish(filters)))
    .orderBy(asc(dishes.name), asc(dishes.id));
  const [hidden] = await db.select({ total: count() }).from(dishes).where(and(inRestaurant, not(safe)));
  return { restaurant, items, hiddenForSafety: hidden?.total ?? 0 };
}

/**
 * The kinds of dishes one person can order at this moment, by cuisine: "Masala Dosa", not each of
 * its sizes. Short enough to tell an assistant, so that it never has to guess what we sell.
 */
export async function whatIsOnOffer(db: Database, city: string, needs: DietaryNeeds, now: Date, openingHours?: OpeningHours) {
  const dish = sql<string>`regexp_replace(${dishes.name}, '\\s*\\(.*\\)$', '')`;
  const rows = await db
    .selectDistinct({ cuisine: restaurants.cuisine, dish })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(and(eq(restaurants.city, city), isSafeFor(db, needs), canOrder(now, openingHours ?? "enforced")))
    .orderBy(restaurants.cuisine, dish);
  const byCuisine: Record<string, string[]> = Object.fromEntries([...Map.groupBy(rows, (r) => r.cuisine)].map(([cuisine, list]) => [cuisine, list.map((r) => r.dish)]));
  // "We have no Chinese food" and "all our Chinese food contains soy" are different answers.
  const open = await db
    .selectDistinct({ cuisine: restaurants.cuisine })
    .from(restaurants)
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(and(eq(restaurants.city, city), canOrder(now, openingHours ?? "enforced")))
    .orderBy(restaurants.cuisine);
  return { byCuisine, nothingSafeIn: open.map((r) => r.cuisine).filter((c) => !(c in byCuisine)) };
}
