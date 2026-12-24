import "server-only";
import { and, asc, count, desc, eq, gte, ilike, lte, min, not, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { cities, cuisines, dishAllergens, dishes, restaurants } from "@/server/db/schema";
import { DomainError } from "@/server/domain/errors";
import { distanceKm, etaMinutes, isTakingOrders, type Position } from "./availability";
import { isSafeFor, type DietaryNeeds } from "./safety";
import type { Allergen, VegType } from "./vocabulary";

export interface CatalogFilters {
  city: string;
  /** The delivery address. Without it, the centre of the city is used. */
  position?: Position;
  /** Required on purpose: every caller has to say what the diner can't eat. */
  needs: DietaryNeeds;
  dish?: string;
  restaurant?: string;
  cuisine?: string;
  vegType?: VegType;
  minSpice?: number;
  maxSpice?: number;
  minRating?: number;
  maxPrice?: number;
  maxEta?: number;
  includeClosed?: boolean;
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

async function resolveCity(db: Database, name: string) {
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

/** Turns filters into one WHERE clause, shared by dish and restaurant search. */
async function plan(db: Database, f: CatalogFilters, now: Date) {
  const city = await resolveCity(db, f.city);
  const position = f.position ?? { lat: city.centreLat, lng: city.centreLng };
  const eta = etaMinutes(position);
  const open = isTakingOrders(now);
  const where = and(
    eq(restaurants.city, city.name),
    isSafeFor(db, f.needs),
    f.includeClosed ? undefined : open,
    f.dish ? containsWords(dishes.name, f.dish) : undefined,
    f.restaurant ? containsWords(sql`${restaurants.name}`, f.restaurant) : undefined,
    f.cuisine ? eq(restaurants.cuisine, await resolveCuisine(db, f.cuisine)) : undefined,
    f.vegType ? eq(dishes.vegType, f.vegType) : undefined,
    f.minSpice === undefined ? undefined : gte(dishes.spiceLevel, f.minSpice),
    f.maxSpice === undefined ? undefined : lte(dishes.spiceLevel, f.maxSpice),
    f.minRating === undefined ? undefined : gte(restaurants.rating, f.minRating),
    f.maxPrice === undefined ? undefined : lte(dishes.price, f.maxPrice),
    f.maxEta === undefined ? undefined : lte(eta, f.maxEta),
  );
  return { where, eta, open, position };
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

export async function searchDishes(db: Database, filters: CatalogFilters, page: Page & { sort: DishSort }, now: Date) {
  const { where, eta, open } = await plan(db, filters, now);
  const order = { rating: [desc(dishes.rating), asc(eta)], price: [asc(dishes.price)], eta: [asc(eta)] }[page.sort];
  const from = () => db.select({ total: count() }).from(dishes).innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(where);
  const items = await db
    .select({ ...dishFields, etaMinutes: eta, restaurant: { ...restaurantFields, takingOrders: open } })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(where)
    .orderBy(...order, asc(dishes.id)) // the id makes paging stable
    .limit(page.limit)
    .offset(page.offset);
  const [counted] = await from();
  return { total: counted?.total ?? 0, items };
}

/** Restaurants with at least one dish that passes every filter. */
export async function searchRestaurants(db: Database, filters: CatalogFilters, page: Page, now: Date) {
  const { where, eta, open, position } = await plan(db, filters, now);
  const matches = db
    .select({
      ...restaurantFields,
      takingOrders: open.as("taking_orders"),
      distanceKm: sql<number>`round(${distanceKm(position)}::numeric, 1)::float8`.as("distance_km"),
      matchingDishes: count().as("matching_dishes"),
      cheapestMatch: min(dishes.price).as("cheapest_match"),
      fastestEtaMinutes: sql<number>`min(${eta})`.as("fastest_eta"),
    })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(where)
    .groupBy(restaurants.id)
    .as("matches");
  const items = await db.select().from(matches).orderBy(desc(matches.rating), asc(matches.fastestEtaMinutes), asc(matches.id)).limit(page.limit).offset(page.offset);
  const [counted] = await db.select({ total: count() }).from(matches);
  return { total: counted?.total ?? 0, items };
}

/** A restaurant's menu, limited to what this person may eat. Says how many dishes were left out. */
export async function getMenu(db: Database, restaurantId: string, needs: DietaryNeeds, now: Date) {
  const [restaurant] = await db
    .select({ ...restaurantFields, city: restaurants.city, opensAt: restaurants.opensAt, closesAt: restaurants.closesAt, takingOrders: sql<boolean>`${isTakingOrders(now)}` })
    .from(restaurants)
    .where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new DomainError("RESTAURANT_NOT_FOUND", `There is no restaurant ${restaurantId}.`);

  const safe = isSafeFor(db, needs);
  const inRestaurant = eq(dishes.restaurantId, restaurantId);
  const items = await db
    .select(dishFields)
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(inRestaurant, safe))
    .orderBy(asc(dishes.name), asc(dishes.id));
  const [hidden] = await db.select({ total: count() }).from(dishes).where(and(inRestaurant, not(safe)));
  return { restaurant, items, hiddenForSafety: hidden?.total ?? 0 };
}
