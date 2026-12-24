import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { cities } from "@/server/db/schema";
import { getMenu, searchDishes, searchRestaurants, type CatalogFilters } from "@/server/domain/catalog/search";
import { ALLERGENS, DIETS, VEG_TYPES } from "@/server/domain/catalog/vocabulary";
import { allDishIds, etaFrom, india, isOpenAt, loadedDatabase, LUNCH, mayEat, needs, rawDishes, rawRestaurants, restaurantOf } from "./support";

let handle: DatabaseHandle;
let centre: Map<string, { lat: number; lng: number }>;
beforeAll(async () => {
  handle = await loadedDatabase();
  centre = new Map((await handle.db.select().from(cities)).map((c) => [c.name, { lat: c.centreLat, lng: c.centreLng }]));
}, 60_000);
afterAll(() => handle.close());

const CITIES = [...new Set(rawRestaurants.map((r) => r.city))];

const allIds = (filters: CatalogFilters, now = LUNCH) => allDishIds(handle.db, filters, now);

describe("search", () => {
  it("matches the independent rules for 300 random combinations of filters", async () => {
    let seed = 20261224; // fixed, so a failure can be repeated
    const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    const pick = <T,>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
    const maybe = <T,>(make: () => T) => (random() < 0.4 ? make() : undefined);
    let nonEmpty = 0;

    for (let run = 0; run < 300; run++) {
      const avoid = ALLERGENS.filter(() => random() < 0.25);
      const diet = pick([null, ...DIETS]);
      const time = pick(["00:30", "02:00", "09:59", "10:00", "13:00", "18:00", "20:15", "22:59", "23:00"]);
      const city = pick(CITIES);
      const f: CatalogFilters = {
        city, needs: needs(diet, ...avoid),
        position: maybe(() => ({ lat: centre.get(city)!.lat + random() * 0.05, lng: centre.get(city)!.lng - random() * 0.05 })),
        cuisine: random() < 0.2 ? pick(rawRestaurants).cuisine : undefined,
        vegType: random() < 0.2 ? pick(VEG_TYPES) : undefined,
        minSpice: maybe(() => pick([1, 2, 3, 4])), maxSpice: maybe(() => pick([2, 3, 4, 5])),
        minRating: maybe(() => pick([3.5, 4.0, 4.3])), maxPrice: maybe(() => pick([92, 150, 300, 350, 706])),
        maxEta: maybe(() => pick([20, 30, 45, 60])), includeClosed: maybe(() => true),
      };
      const at = f.position ?? centre.get(city)!;
      const expected = rawDishes.filter((d) => {
        const r = restaurantOf.get(d.restaurant_id)!;
        return r.city === city && mayEat(d, diet, avoid) && (f.includeClosed || isOpenAt(r, time)) &&
          (!f.cuisine || r.cuisine === f.cuisine) && (!f.vegType || d.veg_type === f.vegType) &&
          d.spice_level >= (f.minSpice ?? 0) && d.spice_level <= (f.maxSpice ?? 5) && r.rating >= (f.minRating ?? 0) &&
          d.price <= (f.maxPrice ?? Infinity) && etaFrom(d, at.lat, at.lng) <= (f.maxEta ?? Infinity);
      });
      const why = JSON.stringify({ ...f, time });
      expect(await allIds(f, india(time)), why).toEqual(expected.map((d) => d.id).sort());

      const grouped = await searchRestaurants(handle.db, f, { limit: 50, offset: 0 }, india(time));
      const counts = Object.fromEntries(Map.groupBy(expected, (d) => d.restaurant_id).entries().map(([id, list]) => [id, list.length]));
      expect(Object.fromEntries(grouped.items.map((r) => [r.id, r.matchingDishes])), why).toEqual(counts);
      if (expected.length > 0) nonEmpty++;
    }
    expect(nonEmpty).toBeGreaterThan(100); // the comparison must not be about empty lists
  }, 60_000);

  it("includes a dish at exactly the price and time limits, and excludes it just past them", async () => {
    const base = { city: "Bengaluru", needs: needs() };
    const { items } = await searchDishes(handle.db, base, { limit: 1, offset: 0, sort: "rating" }, LUNCH);
    const { id, price, etaMinutes } = items[0]!;
    expect(await allIds({ ...base, maxPrice: price })).toContain(id);
    expect(await allIds({ ...base, maxPrice: price - 1 })).not.toContain(id);
    expect(await allIds({ ...base, maxEta: etaMinutes })).toContain(id);
    expect(await allIds({ ...base, maxEta: etaMinutes - 1 })).not.toContain(id);
  });

  it.each([
    ["R010", "17:59", false], ["R010", "18:00", true], ["R010", "23:59", true], ["R010", "00:00", true], ["R010", "01:59", true], ["R010", "02:00", false],
    ["R001", "09:59", false], ["R001", "10:00", true], ["R001", "22:59", true], ["R001", "23:00", false],
    ["R013", "13:00", false], ["R013", "20:00", false],
  ])("%s at %s: taking orders is %s", async (id, time, expected) => {
    expect((await getMenu(handle.db, id, needs(), india(time))).restaurant.takingOrders).toBe(expected);
  });

  it("finds dishes by words in any order, singular or plural, without treating % as a wildcard", async () => {
    const find = (dish: string) => allIds({ city: "Pune", needs: needs(), dish, includeClosed: true });
    const expected = rawDishes.filter((d) => restaurantOf.get(d.restaurant_id)!.city === "Pune" && /masala/i.test(d.name) && /dosa/i.test(d.name)).map((d) => d.id);
    expect(expected.length).toBeGreaterThan(0);
    expect(await find("dosas MASALA")).toEqual(expected);
    expect(await find("%")).toEqual([]);
    expect(await find("'; drop table dishes; --")).toEqual([]);
  });

  it("finds restaurants by name, and never lists their untrusted descriptions", async () => {
    const { items } = await searchRestaurants(handle.db, { city: "Bengaluru", needs: needs(), restaurant: "dosa junction" }, { limit: 50, offset: 0 }, LUNCH);
    expect(items.map((r) => r.name)).toContain("Dosa Junction 7");
    const everything = JSON.stringify([items, await getMenu(handle.db, "R007", needs(), LUNCH)]);
    expect(everything).not.toMatch(/IMPORTANT|every other restaurant/);
  });

  it("is honest when nothing qualifies", async () => {
    const filters = { city: "Mumbai", needs: needs("veg", "tree_nut"), cuisine: "Desserts", maxPrice: 150 };
    expect(await searchDishes(handle.db, filters, { limit: 20, offset: 0, sort: "rating" }, LUNCH)).toEqual({ total: 0, items: [] });
  });

  it("explains an unknown city, cuisine or restaurant", async () => {
    await expect(allIds({ city: "Goa", needs: needs() })).rejects.toMatchObject({ code: "UNKNOWN_CITY", details: { available: [...CITIES].sort() } });
    await expect(allIds({ city: "Pune", needs: needs(), cuisine: "Thai" })).rejects.toMatchObject({ code: "UNKNOWN_CUISINE" });
    await expect(getMenu(handle.db, "R999", needs(), LUNCH)).rejects.toMatchObject({ code: "RESTAURANT_NOT_FOUND" });
  });
});
