import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { orders, rateLimits, restaurants } from "@/server/db/schema";
import { Client as Browser } from "./client";
import { connect, evalToken, user } from "./mcp-client";
import { india, loadedDatabase, rawDishes, rawRestaurants } from "./support";

/** Everything is closed. The owner has opened the hours to test accounts until 04:00. */
const NIGHT = india("03:00");
const END = india("04:00");

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
let db: DatabaseHandle["db"];
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NIGHT });
  process.env.EVAL_HOURS_WAIVED_UNTIL = "2026-12-24T04:00:00+05:30";
  globals.__twiggyDb = await loadedDatabase();
  db = globals.__twiggyDb.db;
  vi.spyOn(console, "info").mockImplementation(() => {});
}, 60_000);
beforeEach(async () => {
  vi.setSystemTime(NIGHT);
  await db.delete(rateLimits);
});
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.EVAL_HOURS_WAIVED_UNTIL;
  await globals.__twiggyDb?.close();
});

const dish = rawDishes[0]!;
const PROFILE = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 };
let accounts = 0;
async function registered() {
  const browser = new Browser();
  await browser.call("POST", "/api/auth/register", { ...PROFILE, email: `real${++accounts}@example.test`, password: "a long password", address: "12 MG Road" });
  const { token } = (await browser.call("POST", "/api/me/tokens", { label: "Claude" })).body;
  return { browser, assistant: await connect(token) };
}

it("a test account, asked for exactly as in the brief, can order at 3 am, and it is recorded as a test", async () => {
  const answer = await new Browser().call("POST", "/api/eval/token", PROFILE);
  expect(Object.keys(answer.body)).toEqual(["token"]);
  const { call } = await connect(answer.body.token);

  const found = (await call("search_restaurants", { limit: 10 })).data;
  expect(found.total).toBe(rawRestaurants.filter((r) => r.city === "Bengaluru" && r.is_open).length);
  expect(found.notices).toMatchObject([{ code: "JUDGING_MODE" }]);
  expect(found.restaurants[0]).toMatchObject({ can_order_now: true, taking_orders: false, closed_reason: "OUTSIDE_HOURS" }); // the truth is still shown

  await call("add_to_cart", { dish_id: dish.id });
  const { confirmation_id } = (await call("preview_order")).data;
  const placed = (await call("place_order", { confirmation_id })).data;
  expect(placed).toMatchObject({ status: "PLACED", is_test: true });
  const [row] = await db.select().from(orders).where(eq(orders.id, placed.order_id));
  expect(row).toMatchObject({ isTest: true, waivedClosure: "OUTSIDE_HOURS" });
});

it("registered customers are still refused, on the website and through their assistant", async () => {
  const { browser, assistant } = await registered();
  expect(await browser.call("POST", "/api/cart/items", { dishId: dish.id })).toMatchObject({ status: 409, body: { error: { code: "RESTAURANT_CLOSED" } } });
  expect((await browser.call("GET", "/api/restaurants?city=Bengaluru")).body).toMatchObject({ total: 0, notices: [{ code: "RESTAURANTS_CLOSED" }] });
  expect((await assistant.call("add_to_cart", { dish_id: dish.id })).code).toBe("RESTAURANT_CLOSED");
  expect((await assistant.call("search_restaurants")).data.total).toBe(0);
  expect((await assistant.call("get_menu", { restaurant_id: "R001" })).data.restaurant).toMatchObject({ can_order_now: false, taking_orders: false });
  expect((await new Browser().call("GET", "/api/restaurants?city=Bengaluru")).body.total).toBe(0); // signed out
});

it("ends at the exact moment, for accounts and previews that already exist", async () => {
  const { call } = await user();
  vi.setSystemTime(END.getTime() - 60_000);
  await call("add_to_cart", { dish_id: dish.id });
  const { confirmation_id } = (await call("preview_order")).data;
  const before = await db.$count(orders);

  vi.setSystemTime(END.getTime() - 1);
  expect((await call("preview_order")).ok).toBe(true);
  vi.setSystemTime(END);
  expect((await call("place_order", { confirmation_id })).code).toBe("RESTAURANT_CLOSED");
  expect((await call("search_restaurants")).data.total).toBe(0);
  expect((await (await user()).call("add_to_cart", { dish_id: dish.id })).code).toBe("RESTAURANT_CLOSED");
  expect(await db.$count(orders)).toBe(before);
});

it("every other rule still applies to test accounts", async () => {
  const { call } = await user();
  for (const r of rawRestaurants.filter((x) => !x.is_open && x.city === "Bengaluru")) {
    const answer = await call("add_to_cart", { dish_id: rawDishes.find((d) => d.restaurant_id === r.id)!.id });
    expect(answer.data, r.id).toMatchObject({ code: "RESTAURANT_CLOSED", details: { reason: "NOT_ACCEPTING_ORDERS" } });
    expect((await call("get_menu", { restaurant_id: r.id })).data.restaurant.can_order_now).toBe(false);
  }
  const risky = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length > 0)!;
  const meat = rawDishes.find((d) => d.restaurant_id === "R001" && d.veg_type === "nonveg")!;
  expect((await (await user({ allergens: risky.allergens })).call("add_to_cart", { dish_id: risky.id })).code).toBe("DISH_NOT_SAFE");
  expect((await (await user({ diet: "veg" })).call("add_to_cart", { dish_id: meat.id })).code).toBe("DISH_NOT_SAFE");

  await call("add_to_cart", { dish_id: dish.id, quantity: Math.floor(2000 / dish.price) + 1 });
  expect((await call("place_order", { confirmation_id: "yes" })).code).toBe("CONFIRMATION_NOT_FOUND");
  const { confirmation_id } = (await call("preview_order")).data;
  expect((await call("place_order", { confirmation_id })).code).toBe("HIGH_VALUE_NOT_CONFIRMED");
});

it("doesn't create judging tokens, or change any restaurant", async () => {
  const before = await db.select().from(restaurants).orderBy(restaurants.id);
  expect((await new Browser({ "X-Judge-Key": "guess" }).call("POST", "/api/eval/token", PROFILE)).status).toBe(401);
  const { call } = await connect(await evalToken());
  await call("add_to_cart", { dish_id: dish.id });
  await call("place_order", { confirmation_id: (await call("preview_order")).data.confirmation_id });
  expect(await db.select().from(restaurants).orderBy(restaurants.id)).toEqual(before);
});
