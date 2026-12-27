import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { GET as getDishes } from "@/app/api/dishes/route";
import { GET as getMenuRoute } from "@/app/api/restaurants/[id]/menu/route";
import { GET as getRestaurants } from "@/app/api/restaurants/route";
import type { DatabaseHandle } from "@/server/db/client";
import { RATE_LIMITS } from "@/server/domain/rate-limit";
import { issueEvalToken } from "@/server/domain/identity/access";
import { Client } from "./client";
import { india, loadedDatabase, LUNCH } from "./support";

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
beforeAll(async () => {
  globals.__twiggyDb = await loadedDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: LUNCH });
}, 60_000);
afterAll(async () => {
  vi.useRealTimers();
  await globals.__twiggyDb?.close();
});

async function call(path: string) {
  const request = new Request(`http://test${path}`);
  const id = /restaurants\/([^/]+)\/menu/.exec(path)?.[1];
  const response = id ? await getMenuRoute(request, { params: Promise.resolve({ id }) }) : path.startsWith("/api/dishes") ? await getDishes(request) : await getRestaurants(request);
  return { status: response.status, body: await response.json() };
}

describe("catalogue API", () => {
  it("answers the brief's example: spicy, vegetarian, no peanuts, under 300, within 30 minutes", async () => {
    const { status, body } = await call("/api/dishes?city=bengaluru&diet=veg&allergens=peanut&min_spice=3&max_price=300&max_eta=30&sort=eta");
    expect(status).toBe(200);
    expect(body.total).toBeGreaterThan(0);
    expect(body.applied).toEqual({ diet: "veg", avoidedAllergens: ["peanut"] });
    for (const d of body.items) {
      expect(d).toMatchObject({ vegType: "veg", restaurant: { takingOrders: true } });
      expect(d.allergens).not.toContain("peanut");
      expect([d.spiceLevel >= 3, d.price <= 300, d.etaMinutes <= 30]).toEqual([true, true, true]);
    }
  });

  it("accepts allergens as a list or repeated", async () => {
    const a = await call("/api/restaurants?city=Pune&allergens=dairy,soy");
    const b = await call("/api/restaurants?city=Pune&allergens=dairy&allergens=soy");
    expect(a.body).toEqual(b.body);
    expect(a.body.applied.avoidedAllergens).toEqual(["dairy", "soy"]);
  });

  it("explains an empty result caused by an allergen we don't track", async () => {
    const { body } = await call("/api/dishes?city=Pune&allergens=sesame");
    expect(body).toMatchObject({ total: 0, items: [], notices: [{ code: "ALLERGEN_NOT_TRACKED", allergens: ["sesame"] }] });
  });

  it("says so when dishes match but every restaurant is closed", async () => {
    vi.setSystemTime(india("09:53"));
    try {
      for (const kind of ["dishes", "restaurants"]) {
        const { body } = await call(`/api/${kind}?city=Pune`);
        expect(body).toMatchObject({ total: 0, items: [], notices: [{ code: "RESTAURANTS_CLOSED", dishes: 500 }] });
        expect(body).not.toHaveProperty("matchesClosedNow");
      }
      const { body } = await call("/api/dishes?city=Pune&include_closed=true&limit=1");
      expect(body).toMatchObject({ total: 500, notices: [], items: [{ restaurant: { takingOrders: false } }] });
    } finally {
      vi.setSystemTime(LUNCH);
    }
  });

  it.each([
    ["a misspelt safety filter", "/api/dishes?city=Pune&alergens=peanut"],
    ["an empty allergen list", "/api/dishes?city=Pune&allergens="],
    ["a trailing comma", "/api/dishes?city=Pune&allergens=peanut,"],
    ["an unknown diet", "/api/dishes?city=Pune&diet=vegan"],
    ["two diets", "/api/dishes?city=Pune&diet=veg&diet=nonveg"],
    ["no city", "/api/dishes"],
    ["a negative price", "/api/dishes?city=Pune&max_price=-5"],
    ["a price that isn't a number", "/api/dishes?city=Pune&max_price=cheap"],
    ["latitude alone", "/api/dishes?city=Pune&lat=18.5"],
    ["too large a page", "/api/restaurants?city=Pune&limit=51"],
    ["a misspelt menu filter", "/api/restaurants/R001/menu?allergen=peanut"],
  ])("refuses %s", async (_, path) => {
    expect(await call(path)).toMatchObject({ status: 400, body: { error: { code: "INVALID_INPUT" } } });
  });

  it("returns a safe menu, and 404 for a restaurant that doesn't exist", async () => {
    const { body } = await call("/api/restaurants/R001/menu?diet=jain&allergens=dairy");
    expect(body.items.length + body.hiddenForSafety).toBe(25);
    expect((await call("/api/restaurants/R999/menu")).status).toBe(404);
  });

  it("hides internal errors", async () => {
    const real = globals.__twiggyDb;
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    globals.__twiggyDb = { db: { select: () => { throw new Error("secret detail"); } }, close: async () => {} } as unknown as DatabaseHandle;
    const result = await call("/api/dishes?city=Pune");
    globals.__twiggyDb = real;
    expect(result.status).toBe(500);
    expect(JSON.stringify(result.body)).not.toContain("secret");
    expect(spy).toHaveBeenCalledOnce();
    spy.mockRestore();
  });
});

describe("signed-in search", () => {
  it("always applies the person's own diet and allergies", async () => {
    const { token } = await issueEvalToken(globals.__twiggyDb!.db, { diet: "jain", allergens: ["dairy"], city: "Pune", budget: null }, null, undefined, LUNCH);
    const search = async (query: string) => (await getDishes(new Request(`http://test/api/dishes?city=Pune${query}`, { headers: { Authorization: `Bearer ${token}` } }))).json();
    expect((await search("")).applied).toEqual({ diet: "jain", avoidedAllergens: ["dairy"] });
    expect((await search("&allergens=soy")).applied).toEqual({ diet: "jain", avoidedAllergens: ["dairy", "soy"] });
    expect(await search("&diet=nonveg")).toMatchObject({ error: { code: "INVALID_INPUT" } });
  });
});

it("limits searches by address", async () => {
  vi.setSystemTime(LUNCH.getTime() + 3600_000);
  const search = () => getDishes(new Request("http://test/api/dishes?city=Pune&limit=1"));
  for (let i = 0; i < RATE_LIMITS.catalogue.max; i++) expect((await search()).status).toBe(200);
  expect((await search()).status).toBe(429);
  vi.setSystemTime(LUNCH);
}, 60_000);

it("the front page offers only dishes that this visitor can find and order now", async () => {
  let minute = 90; // each visitor gets a fresh minute, so the rate limit stays out of the way
  const visitor = new Client();
  const lists: string[] = [];
  for (const who of ["city=Bengaluru&diet=veg", "city=Delhi&diet=nonveg", "city=Chennai&diet=jain&allergens=dairy,peanut"]) {
    vi.setSystemTime(LUNCH.getTime() + minute++ * 60_000);
    const { status, body } = await visitor.call("GET", `/api/on-offer?${who}`);
    expect(status).toBe(200);
    expect(body.dishes.length).toBeGreaterThan(0);
    expect(new Set(body.dishes).size).toBe(body.dishes.length);
    for (const dish of body.dishes) {
      const found = await visitor.call("GET", `/api/dishes?${who}&limit=1&dish=${encodeURIComponent(dish)}`);
      expect(found.body.total, `${dish}, ${who}`).toBeGreaterThan(0);
    }
    lists.push(body.dishes.join());
  }
  // The bug this replaced: every visitor was offered the same ten dishes.
  expect(lists[0]).not.toMatch(/Fish Fry|Veg Dum Biryani|Paneer Tikka Salad|Chicken/);

  expect((await visitor.call("GET", "/api/on-offer?city=Pune&alergens=peanut")).status).toBe(400);
  expect((await visitor.call("GET", "/api/on-offer?city=Atlantis")).body.error.code).toBe("UNKNOWN_CITY");
  vi.setSystemTime(india("03:00"));
  expect((await visitor.call("GET", "/api/on-offer?city=Pune&diet=veg")).body).toEqual({ city: "Pune", dishes: [] });
});
