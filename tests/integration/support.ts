import rawDishes from "../../data/dishes.json";
import rawRestaurants from "../../data/restaurants.json";
import { expect } from "vitest";
import { createDatabase, type Database } from "@/server/db/client";
import { migrate } from "@/server/db/migrate";
import { searchDishes, type CatalogFilters } from "@/server/domain/catalog/search";
import { resolveAllergens, type Diet } from "@/server/domain/catalog/vocabulary";
import { loadDataset } from "@/server/ingest/load";
import { validateDataset, type Dataset } from "@/server/ingest/validate";

export { rawDishes, rawRestaurants };
export type RawDish = (typeof rawDishes)[number];
export type RawRestaurant = (typeof rawRestaurants)[number];

export function officialDataset(): Dataset {
  const result = validateDataset({ restaurants: rawRestaurants, dishes: rawDishes });
  if (!result.ok) throw new Error("the official dataset should be valid");
  return result.dataset;
}

export async function loadedDatabase() {
  const handle = createDatabase("pglite:memory://");
  await migrate(handle.db);
  await loadDataset(handle.db, officialDataset());
  return handle;
}

/** 13:00 in India: ordinary restaurants are open, evening ones are not. */
export const LUNCH = new Date("2026-12-24T07:30:00Z");
export const india = (hhmm: string) => new Date(`2026-12-24T${hhmm}:00+05:30`);

export const needs = (diet: Diet | null = null, ...avoid: string[]) => ({ diet, allergens: resolveAllergens(avoid) });

/** Every matching id, across pages. */
export async function allDishIds(db: Database, filters: CatalogFilters, now = LUNCH): Promise<string[]> {
  const ids: string[] = [];
  for (let offset = 0; ; offset += 50) {
    const { items, total } = await searchDishes(db, filters, { limit: 50, offset, sort: "price" }, now);
    ids.push(...items.map((i) => i.id));
    if (items.length < 50) {
      expect(ids).toHaveLength(total);
      return ids.sort();
    }
  }
}

// ---- An independent statement of the rules, in plain JavaScript over the raw files.
// It shares no code with the SQL, so a mistake there can't hide here.
export const restaurantOf = new Map(rawRestaurants.map((r) => [r.id, r]));

export function mayEat(d: RawDish, diet: Diet | null, avoid: readonly string[]): boolean {
  if (diet === "jain" && !(d.veg_type === "veg" && d.jain_friendly)) return false;
  if (diet === "veg" && d.veg_type !== "veg") return false;
  if (diet === "eggetarian" && d.veg_type === "nonveg") return false;
  return !d.allergens.some((a) => avoid.includes(a));
}

export function isOpenAt(r: RawRestaurant, hhmm: string): boolean {
  if (!r.is_open) return false;
  const [from = "", to = ""] = r.open_hours.split("-");
  return from < to ? hhmm >= from && hhmm < to : hhmm >= from || hhmm < to;
}

export function etaFrom(d: RawDish, lat: number, lng: number): number {
  const r = restaurantOf.get(d.restaurant_id)!;
  const rad = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(rad(lat - r.lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(r.lat)) * Math.sin(rad(lng - r.lng) / 2) ** 2;
  return d.prep_minutes + Math.ceil(((2 * 6371 * Math.asin(Math.sqrt(h))) / 20) * 60);
}
