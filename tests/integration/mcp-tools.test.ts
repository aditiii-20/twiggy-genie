import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { rateLimits } from "@/server/db/schema";
import { PROTOCOLS, user } from "./mcp-client";
import { india, isOpenAt, loadedDatabase, LUNCH, mayEat, rawDishes, rawRestaurants, restaurantOf } from "./support";

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
beforeAll(async () => {
  globals.__twiggyDb = await loadedDatabase();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.spyOn(console, "info").mockImplementation(() => {});
}, 60_000);
beforeEach(async () => {
  vi.setSystemTime(LUNCH);
  await globals.__twiggyDb!.db.delete(rateLimits);
});
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await globals.__twiggyDb?.close();
});

const dish = rawDishes[0]!;
type Found = { restaurant_id: string; matching_dishes: number; top_matches: { dish_id: string; eta_minutes: number; rating: number }[] };

describe.each(PROTOCOLS)("protocol mode %s", (era) => {
  it("lists the brief's eight tools and update_cart, each fully described", async () => {
    const { client } = await user({}, era);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "update_cart", "view_cart"]);
    for (const t of tools) {
      expect(t.description!.length, t.name).toBeGreaterThan(40);
      expect(t.inputSchema, t.name).toMatchObject({ type: "object", additionalProperties: false });
      expect(t.outputSchema, t.name).toMatchObject({ type: "object" });
      expect(JSON.stringify([t.inputSchema, t.outputSchema]), `${t.name}: some assistants reject a list of types`).not.toContain('"type":[');
      expect(t.annotations?.readOnlyHint, t.name).toBe(["search_restaurants", "get_menu", "view_cart", "track_order"].includes(t.name));
      // Nobody can say who they are, or where to deliver, through an argument.
      expect(Object.keys(t.inputSchema.properties ?? {}).join(), t.name).not.toMatch(/user|email|token|address|diet|price_total/);
    }
    expect(tools.find((t) => t.name === "place_order")!.inputSchema.required).toEqual(["confirmation_id"]);
    expect(client.getInstructions()).toMatch(/clearly say yes/);
  });

  it("goes from search to a cancelled order", async () => {
    const { call } = await user({}, era);
    const found = await call("search_restaurants", { cuisine: "south indian", max_price: 300 });
    const pick = found.data.restaurants[0];
    expect(pick.top_matches.length).toBeGreaterThan(0);
    const { dish_id } = pick.top_matches[0];
    expect((await call("get_menu", { restaurant_id: pick.restaurant_id })).data.dishes.map((d: { dish_id: string }) => d.dish_id)).toContain(dish_id);

    expect((await call("add_to_cart", { dish_id })).data).toMatchObject({ restaurant: { restaurant_id: pick.restaurant_id }, items: [{ dish_id, quantity: 1 }], problem: null });
    const two = await call("update_cart", { dish_id, quantity: 2 });
    expect((await call("view_cart")).data).toEqual(two.data);

    const preview = await call("preview_order");
    expect(preview.data).toMatchObject({ total: two.data.total, items: [{ dish_id, quantity: 2 }], deliver_to: { city: "Bengaluru", address: null }, next_step: expect.stringContaining("only after they say yes") });
    const placed = await call("place_order", { confirmation_id: preview.data.confirmation_id });
    expect(placed.data).toMatchObject({ status: "PLACED", total: two.data.total, already_placed: false, can_cancel: true });
    const { order_id } = placed.data;

    vi.setSystemTime(LUNCH.getTime() + 60_000);
    expect((await call("track_order", { order_id })).data.status).toBe("ACCEPTED");
    expect((await call("track_order")).data.order_id).toBe(order_id);
    expect((await call("cancel_order", { order_id })).data).toMatchObject({ status: "CANCELLED", can_cancel: false });
    expect((await call("view_cart")).data).toMatchObject({ items: [], total: 0, restaurant: null });
  });

  it("gives the same answer as text and as structured data", async () => {
    const { call } = await user({}, era);
    const { data, text } = await call("get_menu", { restaurant_id: "R001" });
    expect(JSON.parse(text)).toEqual(data);
  });
});

describe("search_restaurants", () => {
  it("answers the brief's example correctly", async () => {
    const { call } = await user({ diet: "veg", allergens: ["peanut"] });
    const { data } = await call("search_restaurants", { min_spice: 3, max_price: 300, max_eta_minutes: 30, limit: 10 });
    expect(data).toMatchObject({ applied: { diet: "veg", avoided_allergens: ["peanut"] }, notices: [] });
    expect(data.total).toBeGreaterThan(0);
    for (const r of data.restaurants) {
      for (const d of r.top_matches) {
        const raw = rawDishes.find((x) => x.id === d.dish_id)!;
        expect(raw.restaurant_id).toBe(r.restaurant_id);
        expect([mayEat(raw, "veg", ["peanut"]), raw.spice_level >= 3, raw.price <= 300, d.eta_minutes <= 30]).toEqual([true, true, true, true]);
        expect(d).toMatchObject({ name: raw.name, price: raw.price, allergens: [...raw.allergens].sort() });
      }
    }
  });

  it("returns every match across pages, with right counts and the best dishes first", async () => {
    const { call } = await user({ diet: "jain", allergens: ["dairy"], city: "Delhi" });
    const seen: Found[] = [];
    for (let offset = 0; ; offset += 7) {
      const { data } = await call("search_restaurants", { limit: 7, offset });
      seen.push(...data.restaurants);
      if (data.restaurants.length < 7) {
        expect(seen).toHaveLength(data.total);
        break;
      }
    }
    const expected = rawRestaurants.filter((r) => r.city === "Delhi" && isOpenAt(r, "13:00")).map((r) => [r.id, rawDishes.filter((d) => d.restaurant_id === r.id && mayEat(d, "jain", ["dairy"])).length] as const).filter(([, n]) => n > 0);
    expect(new Map(seen.map((r) => [r.restaurant_id, r.matching_dishes]))).toEqual(new Map(expected));
    for (const r of seen) {
      expect(r.top_matches).toHaveLength(Math.min(3, r.matching_dishes));
      expect(r.top_matches.map((d) => d.rating)).toEqual(r.top_matches.map((d) => d.rating).sort((a, b) => b - a));
    }
  });

  it("explains an empty result instead of just returning nothing", async () => {
    const { call } = await user({ diet: "veg", allergens: ["tree_nut"], city: "Mumbai" });
    expect((await call("search_restaurants", { cuisine: "Desserts", max_price: 150 })).data).toMatchObject({ total: 0, restaurants: [] });
    vi.setSystemTime(india("03:00"));
    expect((await call("search_restaurants")).data).toMatchObject({ total: 0, notices: [{ code: "RESTAURANTS_CLOSED" }] });
    vi.setSystemTime(LUNCH);
    const allergic = await user({ allergens: ["sesame"] });
    expect((await allergic.call("search_restaurants")).data).toMatchObject({ total: 0, notices: [{ code: "ALLERGEN_NOT_TRACKED", allergens: ["sesame"] }] });
  });

  it("finds a named restaurant, and lists cuisines when one is unknown", async () => {
    const { call } = await user();
    expect((await call("search_restaurants", { restaurant: "dosa junction" })).data.restaurants.map((r: Found) => r.restaurant_id)).toContain("R007");
    expect(await call("search_restaurants", { cuisine: "Thai" })).toMatchObject({ code: "UNKNOWN_CUISINE", data: { details: { available: expect.arrayContaining(["Chinese"]) } } });
    expect((await call("search_restaurants", { city: "bengaluru" })).ok).toBe(true);
    expect((await call("search_restaurants", { city: "Pune" })).code).toBe("OUTSIDE_DELIVERY_AREA");
  });
});

describe("get_menu", () => {
  it("filters inside a menu, and still counts every unsafe dish", async () => {
    const { call } = await user({ diet: "veg", allergens: ["dairy"] });
    for (const id of ["R001", "R007", "R008"]) {
      const menu = rawDishes.filter((d) => d.restaurant_id === id);
      const { data } = await call("get_menu", { restaurant_id: id, max_price: 300, max_spice: 3 });
      expect(data.dishes.map((d: { dish_id: string }) => d.dish_id).sort()).toEqual(menu.filter((d) => mayEat(d, "veg", ["dairy"]) && d.price <= 300 && d.spice_level <= 3).map((d) => d.id));
      expect(data.hidden_for_safety).toBe(menu.filter((d) => !mayEat(d, "veg", ["dairy"])).length);
    }
    expect((await call("get_menu", { restaurant_id: "R999" })).code).toBe("RESTAURANT_NOT_FOUND");
  });

  it("shows a closed restaurant's menu, marked as closed", async () => {
    const { call } = await user();
    expect((await call("get_menu", { restaurant_id: "R013" })).data.restaurant).toMatchObject({ taking_orders: false, closed_reason: "NOT_ACCEPTING_ORDERS" });
  });
});

describe("cart tools", () => {
  it("add_to_cart adds, update_cart sets", async () => {
    const { call } = await user();
    await call("add_to_cart", { dish_id: dish.id, quantity: 2 });
    expect((await call("add_to_cart", { dish_id: dish.id })).data.items[0].quantity).toBe(3);
    for (let i = 0; i < 2; i++) expect((await call("update_cart", { dish_id: dish.id, quantity: 2 })).data.items[0].quantity).toBe(2);
    expect((await call("update_cart", { dish_id: dish.id, quantity: 0 })).data.items).toEqual([]);
    expect((await call("update_cart", { dish_id: dish.id, quantity: 1 })).code).toBe("DISH_NOT_IN_CART");
  });

  it("refuses a second restaurant unless told to replace, and a dish from a different menu than stated", async () => {
    const { call } = await user();
    const other = rawDishes.find((d) => { const r = restaurantOf.get(d.restaurant_id)!; return r.id !== "R001" && r.city === "Bengaluru" && isOpenAt(r, "13:00"); })!;
    expect((await call("add_to_cart", { dish_id: dish.id, restaurant_id: other.restaurant_id })).code).toBe("DISH_NOT_FOUND");
    expect((await call("add_to_cart", { dish_id: dish.id, restaurant_id: "R001" })).ok).toBe(true);
    expect((await call("add_to_cart", { dish_id: other.id })).code).toBe("CART_HAS_OTHER_RESTAURANT");
    expect((await call("add_to_cart", { dish_id: other.id, replace_cart: true })).data.items).toMatchObject([{ dish_id: other.id }]);
  });

  it("warns when the total is over the budget", async () => {
    const { call } = await user({ budget: 1 });
    expect((await call("add_to_cart", { dish_id: dish.id })).data.over_budget).toBe(true);
    expect((await call("preview_order")).data.over_budget).toBe(true);
  });
});

it("tracking before ordering anything says so", async () => {
  const { call } = await user();
  expect((await call("track_order")).code).toBe("ORDER_NOT_FOUND");
});
