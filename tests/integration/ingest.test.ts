import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { migrate } from "@/server/db/migrate";
import { dishAllergens, dishes, restaurants } from "@/server/db/schema";
import { differences, loadDataset, readDataset } from "@/server/ingest/load";
import { loadedDatabase, officialDataset, rawDishes, rawRestaurants } from "./support";

let handle: DatabaseHandle;
beforeAll(async () => void (handle = await loadedDatabase()), 60_000);
afterAll(() => handle.close());

it("stores every field of all 120 restaurants and 3,000 dishes", async () => {
  const stored = await readDataset(handle.db);
  const tidy = (d: { allergens: string[] | null }) => ({ ...d, allergens: [...(d.allergens ?? ["unknown"])].sort() });
  expect(stored.restaurants).toEqual(rawRestaurants);
  expect(stored.dishes.map(tidy)).toEqual(rawDishes.map(tidy));
});

it("can be run again without changing or duplicating anything", async () => {
  const before = await readDataset(handle.db);
  await migrate(handle.db);
  expect(await loadDataset(handle.db, officialDataset())).toEqual({ restaurants: 120, dishes: 3000, dishAllergens: 3133 });
  const after = await readDataset(handle.db);
  expect(differences(before.dishes, after.dishes)).toEqual([]);
  expect(after.restaurants).toEqual(before.restaurants);
});

it("repairs rows that were changed or added by hand", async () => {
  const { db } = handle;
  await db.update(dishes).set({ price: 1 }).where(eq(dishes.id, "D0001"));
  await db.delete(dishAllergens).where(sql`true`);
  await db.insert(dishes).values({ ...(await db.select().from(dishes).limit(1))[0]!, id: "D9999" });
  await loadDataset(db, officialDataset());
  const stored = await readDataset(db);
  expect(differences(rawDishes, stored.dishes)).toEqual([]);
});

it("rolls back completely if any row fails", async () => {
  const bad = officialDataset();
  bad.dishes[0]!.price = 999;
  bad.dishes[2999]!.restaurant_id = "R999";
  await expect(loadDataset(handle.db, bad)).rejects.toThrow();
  const [first] = await handle.db.select().from(dishes).where(eq(dishes.id, "D0001"));
  expect(first?.price).toBe(rawDishes[0]!.price);
});

it("lets the database itself refuse impossible rows", async () => {
  const { db } = handle;
  await expect(db.insert(dishAllergens).values({ dishId: "D0001", allergen: "penut" })).rejects.toThrow();
  await expect(db.update(dishes).set({ jainFriendly: true, vegType: "nonveg" }).where(eq(dishes.id, "D0001"))).rejects.toThrow();
  await expect(db.update(restaurants).set({ city: "Atlantis" }).where(eq(restaurants.id, "R001"))).rejects.toThrow();
});

it("treats a dish as undeclared unless told otherwise", async () => {
  const { db } = handle;
  await db.insert(dishes).values({ id: "D9998", restaurantId: "R001", name: "New", vegType: "veg", jainFriendly: false, spiceLevel: 0, price: 1, prepMinutes: 1, rating: 0 });
  const [row] = await db.select().from(dishes).where(eq(dishes.id, "D9998"));
  await db.delete(dishes).where(eq(dishes.id, "D9998"));
  expect(row?.allergensDeclared).toBe(false);
});
