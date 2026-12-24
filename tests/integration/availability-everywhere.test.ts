import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { restaurants } from "@/server/db/schema";
import { requireTakingOrders } from "@/server/domain/catalog/availability";
import { getMenu, searchDishes, searchRestaurants } from "@/server/domain/catalog/search";
import { india, loadedDatabase, needs, rawRestaurants } from "./support";

let handle: DatabaseHandle;
beforeAll(async () => void (handle = await loadedDatabase()), 60_000);
afterAll(() => handle.close());
afterEach(async () => void (await handle.db.update(restaurants).set({ closedDays: [] })));

const DAY = 1, EVENING = 10, MARKED_CLOSED = 13;
const id = (n: number) => `R${String(n).padStart(3, "0")}`;
const setClosedDays = (n: number, days: number[]) => handle.db.update(restaurants).set({ closedDays: days }).where(eq(restaurants.id, id(n)));

describe("one rule everywhere", () => {
  it("search, menus and the ordering guard agree on every restaurant", async () => {
    await setClosedDays(DAY, [4]); // 24 December 2026 is a Thursday
    const everyCity = [...new Set(rawRestaurants.map((r) => r.city))];
    for (const at of ["01:59", "02:00", "09:59", "10:00", "13:00", "18:00", "22:59", "23:00"].map(india)) {
      const listed = new Set<string>();
      const withDishes = new Set<string>();
      for (const city of everyCity) {
        const found = await searchRestaurants(handle.db, { city, needs: needs() }, { limit: 50, offset: 0 }, at);
        for (const r of found.items) listed.add(r.id);
        for (let offset = 0; ; offset += 50) {
          const page = await searchDishes(handle.db, { city, needs: needs() }, { limit: 50, offset, sort: "price" }, at);
          for (const d of page.items) withDishes.add(d.restaurant.id);
          if (page.items.length < 50) break;
        }
      }
      for (const r of rawRestaurants) {
        const menu = (await getMenu(handle.db, r.id, needs(), at)).restaurant.takingOrders;
        const order = await requireTakingOrders(handle.db, r.id, at).then(() => true, () => false);
        expect([listed.has(r.id), withDishes.has(r.id), order], `${r.id} at ${at.toISOString()}`).toEqual([menu, menu, menu]);
      }
    }
  }, 60_000);

  it("tells the customer why an order is refused", async () => {
    const attempt = (n: number, at: string) => requireTakingOrders(handle.db, id(n), india(at));
    await expect(attempt(DAY, "13:00")).resolves.toBeNull();
    await expect(attempt(EVENING, "13:00")).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED", message: expect.stringContaining("18:00 to 02:00"), details: { reason: "OUTSIDE_HOURS", opensAt: "18:00", closesAt: "02:00" },
    });
    await expect(attempt(MARKED_CLOSED, "13:00")).rejects.toMatchObject({ details: { reason: "NOT_ACCEPTING_ORDERS" } });
    await setClosedDays(DAY, [4]);
    await expect(attempt(DAY, "13:00")).rejects.toMatchObject({ details: { reason: "CLOSED_TODAY" } });
    await expect(attempt(999, "13:00")).rejects.toMatchObject({ code: "RESTAURANT_NOT_FOUND" });
  });
});
