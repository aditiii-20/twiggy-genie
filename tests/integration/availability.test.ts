import { asc, eq } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { cities, restaurants } from "@/server/db/schema";
import { closedReason, requireTakingOrders } from "@/server/domain/catalog/availability";
import { getMenu, searchDishes, searchRestaurants } from "@/server/domain/catalog/search";
import { india, loadedDatabase, needs, rawRestaurants, restaurantOf } from "./support";

let handle: DatabaseHandle;
beforeAll(async () => void (handle = await loadedDatabase()), 60_000);
afterAll(() => handle.close());
afterEach(async () => {
  await handle.db.update(restaurants).set({ closedDays: [] });
  await handle.db.update(cities).set({ timezone: "Asia/Kolkata" });
});

const DAY = 1, EVENING = 10, MARKED_CLOSED = 13;
const id = (n: number) => `R${String(n).padStart(3, "0")}`;
const setClosedDays = (n: number, days: number[]) => handle.db.update(restaurants).set({ closedDays: days }).where(eq(restaurants.id, id(n)));

const reasonAt = async (n: number, at: Date) => {
  const { restaurant } = await getMenu(handle.db, id(n), needs(), at);
  expect(restaurant.takingOrders).toBe(restaurant.closedReason === null);
  return restaurant.closedReason ?? "OPEN";
};

/** A second opinion using JavaScript's own time zone data, on the raw "10:00-23:00" text. */
function expectedReason(raw: (typeof rawRestaurants)[number], at: Date, zone: string, closedDays: number[]): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: zone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(at).map((p) => [p.type, p.value]),
  );
  const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
  const now = Number(parts.hour) * 60 + Number(parts.minute);
  const today = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday!) + 1;
  const from = minutes(raw.open_hours.slice(0, 5));
  const to = minutes(raw.open_hours.slice(6));
  if (!raw.is_open) return "NOT_ACCEPTING_ORDERS";

  const stillLastNight = to < from && now < to;
  const shift = stillLastNight ? (today === 1 ? 7 : today - 1) : today;
  if (closedDays.includes(shift)) return "CLOSED_TODAY";
  const open = stillLastNight || (now >= from && (to < from || now < to));
  return open ? "OPEN" : "OUTSIDE_HOURS";
}

describe("opening hours", () => {
  it("keeps the dataset's own hours, and invents no closing days", async () => {
    const rows = await handle.db.select().from(restaurants).orderBy(asc(restaurants.id));
    expect(rows.map((r) => `${r.opensAt.slice(0, 5)}-${r.closesAt.slice(0, 5)}`)).toEqual(rawRestaurants.map((r) => r.open_hours));
    expect(rows.filter((r) => r.closedDays.length > 0)).toEqual([]);
  });

  it.each([
    [DAY, "09:59:59", "OUTSIDE_HOURS"], [DAY, "10:00:00", "OPEN"], [DAY, "22:59:59", "OPEN"], [DAY, "23:00:00", "OUTSIDE_HOURS"], [DAY, "00:00:00", "OUTSIDE_HOURS"],
    [EVENING, "17:59:59", "OUTSIDE_HOURS"], [EVENING, "18:00:00", "OPEN"], [EVENING, "23:59:59", "OPEN"], [EVENING, "00:00:00", "OPEN"], [EVENING, "01:59:59", "OPEN"], [EVENING, "02:00:00", "OUTSIDE_HOURS"],
    [MARKED_CLOSED, "13:00:00", "NOT_ACCEPTING_ORDERS"], [MARKED_CLOSED, "03:00:00", "NOT_ACCEPTING_ORDERS"],
  ])("restaurant %i at %s: %s", async (n, time, expected) => {
    expect(await reasonAt(n, new Date(`2026-12-24T${time}+05:30`))).toBe(expected);
  });

  it("agrees with a second implementation for all 120 restaurants, all week, in three time zones", async () => {
    const { db } = handle;
    const closed = new Map<string, number[]>();
    for (let n = 1; n <= 120; n++) if (n % 3 === 0) closed.set(id(n), [(n % 7) + 1, ((n + 3) % 7) + 1]);
    for (const [key, days] of closed) await db.update(restaurants).set({ closedDays: days }).where(eq(restaurants.id, key));

    const seen = new Set<string>();
    // The London week includes the night its clocks go forward.
    for (const [zone, start] of [["Asia/Kolkata", "2026-12-24T18:30:00Z"], ["Europe/London", "2027-03-25T00:00:00Z"], ["America/New_York", "2026-12-24T05:00:00Z"]] as const) {
      await db.update(cities).set({ timezone: zone });
      for (let halfHour = 0; halfHour < 7 * 48; halfHour++) {
        const boundary = Date.parse(start) + halfHour * 30 * 60_000;
        for (const at of [new Date(boundary - 1000), new Date(boundary)]) {
          const rows = await db.select({ id: restaurants.id, reason: closedReason(at) }).from(restaurants).innerJoin(cities, eq(cities.name, restaurants.city));
          const wrong = rows.filter((r) => {
            const expected = expectedReason(restaurantOf.get(r.id)!, at, zone, closed.get(r.id) ?? []);
            seen.add(expected);
            return (r.reason ?? "OPEN") !== expected;
          });
          expect(wrong, `${zone} ${at.toISOString()}`).toEqual([]);
          expect(rows).toHaveLength(120);
        }
      }
    }
    expect([...seen].sort()).toEqual(["CLOSED_TODAY", "NOT_ACCEPTING_ORDERS", "OPEN", "OUTSIDE_HOURS"]);
  }, 60_000);
});

describe("closed days", () => {
  // 28 December 2026 is a Monday.
  it("closes an ordinary restaurant for that whole day only", async () => {
    await setClosedDays(DAY, [1]);
    expect(await reasonAt(DAY, new Date("2026-12-27T13:00:00+05:30"))).toBe("OPEN");
    expect(await reasonAt(DAY, new Date("2026-12-28T13:00:00+05:30"))).toBe("CLOSED_TODAY");
    expect(await reasonAt(DAY, new Date("2026-12-29T13:00:00+05:30"))).toBe("OPEN");
  });

  it("follows the shift, not the calendar, after midnight", async () => {
    await setClosedDays(EVENING, [1]);
    expect(await reasonAt(EVENING, new Date("2026-12-28T01:00:00+05:30"))).toBe("OPEN"); // Sunday's shift
    expect(await reasonAt(EVENING, new Date("2026-12-28T19:00:00+05:30"))).toBe("CLOSED_TODAY");
    expect(await reasonAt(EVENING, new Date("2026-12-29T01:00:00+05:30"))).toBe("CLOSED_TODAY"); // Monday's shift
    expect(await reasonAt(EVENING, new Date("2026-12-29T18:00:00+05:30"))).toBe("OPEN");
  });

  it("wraps from Monday morning back to Sunday", async () => {
    await setClosedDays(EVENING, [7]);
    expect(await reasonAt(EVENING, new Date("2026-12-28T01:00:00+05:30"))).toBe("CLOSED_TODAY");
  });

  it("rejects a weekday that doesn't exist", async () => {
    await expect(setClosedDays(DAY, [8])).rejects.toThrow();
  });
});

describe("time zones", () => {
  it("uses the restaurant's local time for one same moment", async () => {
    const moment = new Date("2026-12-24T05:00:00Z"); // 10:30 in India, 05:00 in London
    expect(await reasonAt(DAY, moment)).toBe("OPEN");
    await handle.db.update(cities).set({ timezone: "Europe/London" }).where(eq(cities.name, restaurantOf.get(id(DAY))!.city));
    expect(await reasonAt(DAY, moment)).toBe("OUTSIDE_HOURS");
    expect(await reasonAt(DAY, new Date("2026-12-24T10:00:00Z"))).toBe("OPEN");
    expect(await reasonAt(DAY, new Date("2026-07-01T09:00:00Z"))).toBe("OPEN"); // summer time: 10:00 there
  });
});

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
    await expect(attempt(DAY, "13:00")).resolves.toBeUndefined();
    await expect(attempt(EVENING, "13:00")).rejects.toMatchObject({
      code: "RESTAURANT_CLOSED", message: expect.stringContaining("18:00 to 02:00"), details: { reason: "OUTSIDE_HOURS", opensAt: "18:00", closesAt: "02:00" },
    });
    await expect(attempt(MARKED_CLOSED, "13:00")).rejects.toMatchObject({ details: { reason: "NOT_ACCEPTING_ORDERS" } });
    await setClosedDays(DAY, [4]);
    await expect(attempt(DAY, "13:00")).rejects.toMatchObject({ details: { reason: "CLOSED_TODAY" } });
    await expect(attempt(999, "13:00")).rejects.toMatchObject({ code: "RESTAURANT_NOT_FOUND" });
  });
});
