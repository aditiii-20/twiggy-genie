import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { dishAllergens, dishes } from "@/server/db/schema";
import { isSafeFor } from "@/server/domain/catalog/safety";
import { getMenu, whatIsOnOffer } from "@/server/domain/catalog/search";
import { ALLERGENS, DIETS } from "@/server/domain/catalog/vocabulary";
import { allDishIds, india, isOpenAt, loadedDatabase, LUNCH, mayEat, needs, rawDishes, rawRestaurants, restaurantOf } from "./support";

let handle: DatabaseHandle;
beforeAll(async () => void (handle = await loadedDatabase()), 60_000);
afterAll(() => handle.close());

describe("dietary safety", () => {
  const subsets = Array.from({ length: 2 ** ALLERGENS.length }, (_, bits) => ALLERGENS.filter((_, i) => bits & (1 << i)));

  it.each([null, ...DIETS])("diet %s: right for all 3,000 dishes and all 128 allergen combinations", async (diet) => {
    for (const avoid of subsets) {
      const rows = await handle.db.select({ id: dishes.id }).from(dishes).where(isSafeFor(handle.db, needs(diet, ...avoid)));
      const expected = rawDishes.filter((d) => mayEat(d, diet, avoid)).map((d) => d.id);
      expect(rows.map((r) => r.id).sort(), `avoiding ${avoid.join("+") || "nothing"}`).toEqual(expected);
    }
  }, 60_000);

  it("hides a dish with unknown allergens from anyone with an allergy", async () => {
    const { db } = handle;
    const target = rawDishes.find((d) => d.allergens.length === 0 && d.veg_type === "veg" && isOpenAt(restaurantOf.get(d.restaurant_id)!, "13:00"))!;
    const { city } = restaurantOf.get(target.restaurant_id)!;
    const visible = async (...avoid: string[]) => (await allDishIds(handle.db, { city, needs: needs("veg", ...avoid) })).includes(target.id);
    expect(await visible("peanut")).toBe(true);

    await db.update(dishes).set({ allergensDeclared: false }).where(eq(dishes.id, target.id));
    try {
      for (const allergen of ALLERGENS) expect(await visible(allergen), allergen).toBe(false);
      expect(await visible()).toBe(true);
      const menu = await getMenu(db, target.restaurant_id, needs(), LUNCH);
      expect(menu.items.find((i) => i.id === target.id)?.allergens).toBeNull();
      expect((await getMenu(db, target.restaurant_id, needs(null, "soy"), LUNCH)).items.some((i) => i.id === target.id)).toBe(false);
    } finally {
      await db.update(dishes).set({ allergensDeclared: true }).where(eq(dishes.id, target.id));
    }
  });

  it("offers nothing for an allergen the dataset doesn't track", async () => {
    expect(await allDishIds(handle.db, { city: "Pune", needs: needs(null, "sesame") })).toEqual([]);
    expect(await allDishIds(handle.db, { city: "Pune", needs: needs(null, "peanut", "sesame") })).toEqual([]);
    const menu = await getMenu(handle.db, "R001", needs(null, "sesame"), LUNCH);
    expect([menu.items.length, menu.hiddenForSafety]).toEqual([0, 25]);
  });

  it("protects a non-vegetarian with an egg allergy from meat dishes that contain egg", async () => {
    const trap = rawDishes.filter((d) => d.veg_type === "nonveg" && d.allergens.includes("egg")).map((d) => d.id);
    expect(trap).toHaveLength(62);
    const rows = await handle.db.select({ id: dishes.id }).from(dishes).where(isSafeFor(handle.db, needs("nonveg", "egg")));
    expect(rows.filter((r) => trap.includes(r.id))).toEqual([]);
  });

  it("reports the true allergens on every menu", async () => {
    const tags = await handle.db.select().from(dishAllergens);
    expect(tags).toHaveLength(3133);
    for (const r of rawRestaurants.slice(0, 20)) {
      const { items, hiddenForSafety } = await getMenu(handle.db, r.id, needs(), LUNCH);
      expect([items.length, hiddenForSafety]).toEqual([25, 0]);
      for (const i of items) expect(i.allergens).toEqual([...rawDishes.find((d) => d.id === i.id)!.allergens].sort());
    }
  });
});

it("the list of what is on offer holds exactly the open, safe dishes of the city, by kind", async () => {
  const base = (name: string) => name.replace(/\s*\(.*\)$/, "");
  for (const city of new Set(rawRestaurants.map((r) => r.city))) {
    for (const [diet, avoid] of [["veg", []], ["jain", ["dairy"]], ["nonveg", ["egg", "gluten"]], ["eggetarian", ["soy"]]] as const) {
      const expected = rawDishes.filter((d) => restaurantOf.get(d.restaurant_id)!.city === city && isOpenAt(restaurantOf.get(d.restaurant_id)!, "13:00") && mayEat(d, diet, avoid));
      const { byCuisine: offer, nothingSafeIn } = await whatIsOnOffer(handle.db, city, needs(diet, ...avoid), LUNCH);
      expect(new Set(Object.values(offer).flat()), `${city} ${diet}`).toEqual(new Set(expected.map((d) => base(d.name))));
      expect(new Set(Object.keys(offer))).toEqual(new Set(expected.map((d) => restaurantOf.get(d.restaurant_id)!.cuisine)));
      const open = new Set(rawRestaurants.filter((r) => r.city === city && isOpenAt(r, "13:00")).map((r) => r.cuisine));
      expect(new Set(nothingSafeIn)).toEqual(new Set([...open].filter((c) => !(c in offer))));
    }
  }
  expect(await whatIsOnOffer(handle.db, "Pune", needs("veg", "sesame"), LUNCH)).toMatchObject({ byCuisine: {}, nothingSafeIn: expect.arrayContaining(["Chinese"]) });
  expect((await whatIsOnOffer(handle.db, "Pune", needs("veg", "soy"), LUNCH)).nothingSafeIn).toEqual(["Chinese"]);
  expect(await whatIsOnOffer(handle.db, "Pune", needs("veg"), india("03:00"))).toEqual({ byCuisine: {}, nothingSafeIn: [] });
  expect(Object.keys((await whatIsOnOffer(handle.db, "Pune", needs("veg"), india("03:00"), "waived")).byCuisine).length).toBeGreaterThan(0);
});
