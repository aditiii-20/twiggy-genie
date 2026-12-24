import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import rawDishes from "../../data/dishes.json";
import rawRestaurants from "../../data/restaurants.json";
import { expect } from "vitest";
import { createDatabase, type Database, type DatabaseHandle } from "@/server/db/client";
import { migrate } from "@/server/db/migrate";
import { searchDishes, type CatalogFilters } from "@/server/domain/catalog/search";
import { resolveAllergens, type Diet } from "@/server/domain/catalog/vocabulary";
import type { Diner } from "@/server/domain/identity/access";
import { addToCart, clearCart } from "@/server/domain/ordering/cart";
import type { OrderLine } from "@/server/domain/ordering/checks";
import { previewOrder } from "@/server/domain/ordering/orders";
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

/** A new, empty database on the server at TEST_DATABASE_URL, deleted when closed. */
async function temporaryDatabase(server: string): Promise<DatabaseHandle> {
  const name = `twiggy_test_${randomUUID().replaceAll("-", "")}`;
  const admin = createDatabase(server);
  await admin.db.execute(sql.raw(`create database ${name}`));
  const url = new URL(server);
  url.pathname = `/${name}`;
  const handle = createDatabase(url.href);
  return {
    db: handle.db,
    close: async () => {
      await handle.close();
      await admin.db.execute(sql.raw(`drop database ${name} with (force)`));
      await admin.close();
    },
  };
}

/** Every test file gets its own database: in memory, or on a real Postgres if TEST_DATABASE_URL is set. */
export async function loadedDatabase(): Promise<DatabaseHandle> {
  const server = process.env.TEST_DATABASE_URL;
  const handle = server ? await temporaryDatabase(server) : createDatabase("pglite:memory://");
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

/** Fills the cart with exactly these dishes and previews it. */
export async function quote(db: Database, diner: Diner, lines: readonly OrderLine[], now: Date) {
  await clearCart(db, diner, now);
  for (const { dishId, quantity } of lines) await addToCart(db, diner, dishId, quantity, false, now);
  return previewOrder(db, diner, now);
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
