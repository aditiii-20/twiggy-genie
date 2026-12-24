import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { Client } from "./client";
import { india, loadedDatabase, LUNCH, mayEat, rawDishes, restaurantOf } from "./support";

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
let me: Client;
beforeAll(async () => {
  globals.__twiggyDb = await loadedDatabase();
  vi.useFakeTimers({ toFake: ["Date"], now: LUNCH });
}, 60_000);
beforeEach(async () => void (me = await user()));
afterAll(async () => {
  vi.useRealTimers();
  await globals.__twiggyDb?.close();
});

const user = async (profile: object = {}) =>
  Client.bearer((await new Client().call("POST", "/api/eval/token", { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500, ...profile })).body.token);
const add = (dishId: string, quantity?: number, extra: object = {}) => me.call("POST", "/api/cart/items", { dishId, quantity, ...extra });
const [a, b] = rawDishes.filter((d) => d.restaurant_id === "R001") as [(typeof rawDishes)[number], (typeof rawDishes)[number]];
const elsewhere = rawDishes.find((d) => {
  const r = restaurantOf.get(d.restaurant_id)!;
  return r.id !== "R001" && r.city === "Bengaluru" && r.is_open && r.open_hours.startsWith("10");
})!;

it("starts empty", async () => {
  expect((await me.call("GET", "/api/cart")).body).toEqual({ restaurant: null, items: [], total: 0, overBudget: false, problem: null, notices: [] });
  expect(await me.call("POST", "/api/orders/preview")).toMatchObject({ status: 409, body: { error: { code: "CART_EMPTY" } } });
});

it("adds, adds more, changes and removes, keeping the total right", async () => {
  await add(a.id, 2);
  await add(a.id);
  const { body } = await add(b.id);
  expect(body).toMatchObject({ restaurant: { id: "R001" }, problem: null, total: a.price * 3 + b.price });
  // "Make it two": setting is repeatable, unlike adding.
  for (let i = 0; i < 2; i++) expect((await me.call("PUT", `/api/cart/items/${a.id}`, { quantity: 2 })).body.total).toBe(a.price * 2 + b.price);
  expect((await me.call("PUT", `/api/cart/items/${a.id}`, { quantity: 0 })).body.items).toMatchObject([{ dishId: b.id, quantity: 1, unitPrice: b.price }]);
  expect((await me.call("DELETE", "/api/cart")).body).toMatchObject({ items: [], restaurant: null });
  expect((await me.call("PUT", `/api/cart/items/${a.id}`, { quantity: 1 })).body.error.code).toBe("DISH_NOT_IN_CART");
});

it("holds one restaurant at a time, and replaces it only when asked", async () => {
  await add(a.id);
  expect(await add(elsewhere.id)).toMatchObject({ status: 409, body: { error: { code: "CART_HAS_OTHER_RESTAURANT" } } });
  expect((await me.call("GET", "/api/cart")).body.items).toMatchObject([{ dishId: a.id }]);
  expect((await add(elsewhere.id, 1, { replaceCart: true })).body).toMatchObject({ restaurant: { id: elsewhere.restaurant_id }, items: [{ dishId: elsewhere.id }] });
  // Emptying the cart one dish at a time frees it for another restaurant too.
  await me.call("PUT", `/api/cart/items/${elsewhere.id}`, { quantity: 0 });
  expect((await add(a.id)).status).toBe(200);
});

it("a refused replacement leaves the old cart alone", async () => {
  await add(a.id);
  expect((await add("D9999", 1, { replaceCart: true })).body.error.code).toBe("DISH_NOT_FOUND");
  const closed = rawDishes.find((d) => !restaurantOf.get(d.restaurant_id)!.is_open)!;
  expect((await add(closed.id, 1, { replaceCart: true })).body.error.code).toBe("RESTAURANT_CLOSED");
  expect((await me.call("GET", "/api/cart")).body.items).toMatchObject([{ dishId: a.id }]);
});

it("refuses every dish on a menu that the person may not eat, by id", async () => {
  me = await user({ diet: "veg", allergens: ["milk", "gluten"] });
  const added = [];
  for (const d of rawDishes.filter((x) => x.restaurant_id === "R001")) {
    const { status, body } = await add(d.id);
    expect(status === 200, d.id).toBe(mayEat(d, "veg", ["dairy", "gluten"]));
    if (status === 200) added.push(d.id);
    else expect(body.error.code).toBe("DISH_NOT_SAFE");
  }
  expect((await me.call("GET", "/api/cart")).body.items.map((i: { dishId: string }) => i.dishId).sort()).toEqual(added.sort());
});

it("refuses bad quantities and unknown fields", async () => {
  for (const quantity of [0, -1, 1.5, 51, "2"]) expect((await add(a.id, quantity as number)).status).toBe(400);
  expect((await add(a.id, 1, { price: 1 })).status).toBe(400);
  await add(a.id, 50);
  expect((await add(a.id)).body.error).toMatchObject({ code: "INVALID_INPUT" });
  expect((await me.call("PUT", `/api/cart/items/${a.id}`, { quantity: 51 })).status).toBe(400);
  expect(await me.call("POST", "/api/cart/items", "{not json")).toMatchObject({ status: 400, body: { error: { code: "INVALID_INPUT" } } });
});

it("carts are private", async () => {
  await add(a.id);
  const other = await user();
  expect((await other.call("GET", "/api/cart")).body.items).toEqual([]);
  expect((await other.call("PUT", `/api/cart/items/${a.id}`, { quantity: 9 })).status).toBe(404);
  await other.call("DELETE", "/api/cart");
  expect((await me.call("GET", "/api/cart")).body.items).toHaveLength(1);
});

it("orders, tracks and cancels over HTTP", async () => {
  await add(a.id);
  const { confirmationId } = (await me.call("POST", "/api/orders/preview")).body;
  const placed = await me.call("POST", "/api/orders", { confirmationId });
  expect(placed.body).toMatchObject({ status: "PLACED", alreadyPlaced: false, canCancel: true, total: a.price });
  const path = `/api/orders/${placed.body.orderId}`;
  vi.setSystemTime(LUNCH.getTime() + 60_000);
  expect((await me.call("GET", path)).body.status).toBe("ACCEPTED");
  expect((await me.call("POST", `${path}/cancel`)).body.status).toBe("CANCELLED");
  expect((await me.call("GET", "/api/orders")).body.orders).toMatchObject([{ orderId: placed.body.orderId, status: "CANCELLED" }]);
  const stranger = await user();
  for (const [method, target] of [["GET", path], ["POST", `${path}/cancel`], ["GET", "/api/orders/not-an-id"]] as const) {
    expect(await stranger.call(method, target)).toMatchObject({ status: 404, body: { error: { code: "ORDER_NOT_FOUND" } } });
  }
  vi.setSystemTime(LUNCH);
});

it("shows when a restaurant closes with dishes still in the cart", async () => {
  await add(a.id);
  vi.setSystemTime(india("23:30"));
  expect((await me.call("GET", "/api/cart")).body).toMatchObject({ total: a.price, problem: { code: "RESTAURANT_CLOSED" } });
  vi.setSystemTime(LUNCH);
});
