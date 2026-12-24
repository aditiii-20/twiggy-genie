import "server-only";
import { isDeepStrictEqual } from "node:util";
import { notInArray, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { allergens, cities, cuisines, dishAllergens, dishes, restaurants } from "@/server/db/schema";
import { ALLERGENS } from "@/server/domain/catalog/vocabulary";
import { CITY_TIMEZONES, type Dataset, type DishRow, type RestaurantRow } from "./validate";

const BATCH = 500; // keeps each statement well under Postgres's 65,535 parameters

function* batches<T>(rows: readonly T[]) {
  for (let i = 0; i < rows.length; i += BATCH) yield rows.slice(i, i + BATCH);
}

const midpoint = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;

function timezoneOf(city: string): string {
  const zone = CITY_TIMEZONES.get(city);
  if (!zone) throw new Error(`No time zone for ${city}`); // validation has already ruled this out
  return zone;
}

export interface LoadReport {
  restaurants: number;
  dishes: number;
  dishAllergens: number;
}

/**
 * Makes the database match the dataset, in one transaction: a failure leaves the old catalogue
 * untouched, and nobody can see a dish whose allergens haven't arrived yet. Safe to repeat.
 */
export async function loadDataset(db: Database, dataset: Dataset): Promise<LoadReport> {
  return db.transaction(async (tx) => {
    const byCity = Map.groupBy(dataset.restaurants, (r) => r.city);
    const cityRows = [...byCity].map(([name, rows]) => ({
      name,
      centreLat: midpoint(rows.map((r) => r.lat)),
      centreLng: midpoint(rows.map((r) => r.lng)),
      timezone: timezoneOf(name),
    }));
    await tx.insert(cities).values(cityRows).onConflictDoUpdate({
      target: cities.name,
      set: { centreLat: sql`excluded.centre_lat`, centreLng: sql`excluded.centre_lng`, timezone: sql`excluded.timezone` },
    });
    await tx.insert(cuisines).values([...new Set(dataset.restaurants.map((r) => r.cuisine))].map((name) => ({ name }))).onConflictDoNothing();
    await tx.insert(allergens).values(ALLERGENS.map((code) => ({ code }))).onConflictDoNothing();

    for (const batch of batches(dataset.restaurants)) {
      await tx.insert(restaurants).values(batch.map(toRestaurant)).onConflictDoUpdate({
        target: restaurants.id,
        // closed_days is left alone: the dataset says nothing about it.
        set: {
          name: sql`excluded.name`,
          city: sql`excluded.city`,
          cuisine: sql`excluded.cuisine`,
          untrustedDescription: sql`excluded.untrusted_description`,
          lat: sql`excluded.lat`,
          lng: sql`excluded.lng`,
          rating: sql`excluded.rating`,
          opensAt: sql`excluded.opens_at`,
          closesAt: sql`excluded.closes_at`,
          isOpen: sql`excluded.is_open`,
          priceBand: sql`excluded.price_band`,
        },
      });
    }
    for (const batch of batches(dataset.dishes)) {
      await tx.insert(dishes).values(batch.map(toDish)).onConflictDoUpdate({
        target: dishes.id,
        set: {
          restaurantId: sql`excluded.restaurant_id`,
          name: sql`excluded.name`,
          vegType: sql`excluded.veg_type`,
          jainFriendly: sql`excluded.jain_friendly`,
          spiceLevel: sql`excluded.spice_level`,
          allergensDeclared: sql`excluded.allergens_declared`,
          price: sql`excluded.price`,
          prepMinutes: sql`excluded.prep_minutes`,
          rating: sql`excluded.rating`,
        },
      });
    }

    await tx.delete(dishAllergens);
    const links = dataset.dishes.flatMap((d) => (d.allergens ?? []).map((allergen) => ({ dishId: d.id, allergen })));
    for (const batch of batches(links)) await tx.insert(dishAllergens).values(batch);

    // Rows that left the dataset. Once orders exist, their foreign keys will block deleting an ordered dish.
    await tx.delete(dishes).where(notInArray(dishes.id, dataset.dishes.map((d) => d.id)));
    await tx.delete(restaurants).where(notInArray(restaurants.id, dataset.restaurants.map((r) => r.id)));

    // Trust nothing: read it all back, and roll back on any difference.
    const stored = await readDataset(tx);
    const wrong = [...differences(dataset.restaurants, stored.restaurants), ...differences(dataset.dishes, stored.dishes)];
    if (wrong.length > 0) {
      throw new Error(`Stored data differs from the dataset for ${wrong.length} row(s): ${wrong.slice(0, 10).join(", ")}`);
    }
    return { restaurants: stored.restaurants.length, dishes: stored.dishes.length, dishAllergens: links.length };
  });
}

function toRestaurant({ description, open_hours, is_open, price_band, ...r }: RestaurantRow): typeof restaurants.$inferInsert {
  const [opensAt = "", closesAt = ""] = open_hours.split("-");
  return { ...r, untrustedDescription: description, opensAt, closesAt, isOpen: is_open, priceBand: price_band };
}

function toDish(d: DishRow): typeof dishes.$inferInsert {
  return {
    id: d.id,
    restaurantId: d.restaurant_id,
    name: d.name,
    vegType: d.veg_type,
    jainFriendly: d.jain_friendly,
    spiceLevel: d.spice_level,
    allergensDeclared: d.allergens !== null,
    price: d.price,
    prepMinutes: d.prep_minutes,
    rating: d.rating,
  };
}

/** The catalogue in the dataset's own shape, so the two can be compared field by field. */
export async function readDataset(db: Pick<Database, "select">): Promise<{ restaurants: RestaurantRow[]; dishes: DishRow[] }> {
  const restaurantRows = await db.select().from(restaurants).orderBy(restaurants.id);
  const dishRows = await db.select().from(dishes).orderBy(dishes.id);
  const links = Map.groupBy(await db.select().from(dishAllergens), (l) => l.dishId);
  return {
    // Fields are listed one by one: closed_days is ours, not the dataset's.
    restaurants: restaurantRows.map((r) => ({
      id: r.id,
      name: r.name,
      city: r.city,
      cuisine: r.cuisine,
      description: r.untrustedDescription,
      lat: r.lat,
      lng: r.lng,
      rating: r.rating,
      open_hours: `${r.opensAt.slice(0, 5)}-${r.closesAt.slice(0, 5)}`,
      is_open: r.isOpen,
      price_band: r.priceBand,
    })),
    dishes: dishRows.map((d) => ({
      id: d.id,
      restaurant_id: d.restaurantId,
      name: d.name,
      veg_type: d.vegType,
      jain_friendly: d.jainFriendly,
      spice_level: d.spiceLevel,
      allergens: d.allergensDeclared ? (links.get(d.id) ?? []).map((l) => l.allergen as (typeof ALLERGENS)[number]) : null,
      price: d.price,
      prep_minutes: d.prepMinutes,
      rating: d.rating,
    })),
  };
}

type Row = { id: string; allergens?: string[] | null };
const sorted = (row: Row) => (row.allergens ? { ...row, allergens: [...row.allergens].sort() } : row);

/** Ids that are missing, extra or different in any field. */
export function differences(expected: readonly Row[], actual: readonly Row[]): string[] {
  const rest = new Map(actual.map((r) => [r.id, r]));
  const wrong = expected.filter((row) => {
    const match = rest.get(row.id);
    rest.delete(row.id);
    return !match || !isDeepStrictEqual(sorted(row), sorted(match));
  });
  return [...wrong.map((r) => r.id), ...rest.keys()];
}
