import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { orderItems, orders, users } from "@/server/db/schema";
import { register } from "@/server/domain/identity/accounts";
import { authenticate, issueEvalToken, type Diner } from "@/server/domain/identity/access";
import { addToCart, clearCart, viewCart } from "@/server/domain/ordering/cart";
import { cancelOrder } from "@/server/domain/ordering/lifecycle";
import { placeOrder, previewOrder } from "@/server/domain/ordering/orders";
import { limitRate, RATE_LIMITS } from "@/server/domain/rate-limit";
import { loadedDatabase, LUNCH, quote, rawDishes, restaurantOf } from "./support";

/**
 * The embedded database runs one transaction at a time, so it can't show a race. Set
 * TEST_DATABASE_URL to run the suite on a real Postgres, where these requests truly overlap. CI does.
 */
let handle: DatabaseHandle;
let db: DatabaseHandle["db"];
beforeAll(async () => {
  handle = await loadedDatabase();
  db = handle.db;
}, 60_000);
afterAll(() => handle.close());

const signIn = async (): Promise<Diner> => {
  const { token } = await issueEvalToken(db, { diet: "nonveg", allergens: [], city: "Bengaluru", budget: null }, null, undefined, LUNCH);
  return authenticate(db, token, "bearer", undefined, LUNCH);
};
const dish = rawDishes[0]!;
const second = rawDishes[1]!;
const cheap = [{ dishId: dish.id, quantity: 1 }];
const together = <T>(n: number, work: (i: number) => Promise<T>) => Promise.allSettled(Array.from({ length: n }, (_, i) => work(i)));
const succeeded = <T>(results: PromiseSettledResult<T>[]) => results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
const codes = (results: PromiseSettledResult<unknown>[]) => results.flatMap((r) => (r.status === "rejected" ? [r.reason.code ?? String(r.reason)] : []));
const ordersOf = (diner: Diner) => db.select().from(orders).where(eq(orders.userId, diner.userId));

describe("simultaneous requests", () => {
  it("placing the same confirmation 20 times makes one order, and everyone gets it", async () => {
    for (let round = 0; round < 5; round++) {
      const diner = await signIn();
      const { confirmationId } = await quote(db, diner, cheap, LUNCH);
      const results = await together(20, () => placeOrder(db, diner, confirmationId, false, LUNCH));
      expect(codes(results)).toEqual([]);
      const placed = succeeded(results);
      expect(placed.filter((o) => !o.alreadyPlaced)).toHaveLength(1);
      expect(new Set(placed.map((o) => o.orderId)).size).toBe(1);
      expect(await ordersOf(diner)).toHaveLength(1);
      expect(await db.select().from(orderItems).where(eq(orderItems.orderId, placed[0]!.orderId))).toHaveLength(1);
    }
  });

  it("ten different confirmations of one cart make one order", async () => {
    for (let round = 0; round < 5; round++) {
      const diner = await signIn();
      await quote(db, diner, cheap, LUNCH);
      const previews = succeeded(await together(10, () => previewOrder(db, diner, LUNCH)));
      expect(previews).toHaveLength(10);
      const results = await together(10, (i) => placeOrder(db, diner, previews[i]!.confirmationId, false, LUNCH));
      expect(succeeded(results)).toHaveLength(1);
      expect(new Set(codes(results))).toEqual(new Set(["CART_CHANGED"]));
      expect(await ordersOf(diner)).toHaveLength(1);
    }
  });

  it("a dish added while ordering is never lost and never sneaks into the order", async () => {
    for (let round = 0; round < 20; round++) {
      const diner = await signIn();
      const { confirmationId } = await quote(db, diner, cheap, LUNCH);
      const add = () => addToCart(db, diner, second.id, 1, false, LUNCH);
      const place = () => placeOrder(db, diner, confirmationId, false, LUNCH);
      const [x, y] = await Promise.allSettled(round % 2 ? [place(), add()] : [add(), place()]);
      const cart = (await viewCart(db, diner, LUNCH)).items.map((i) => i.dishId);
      const [order] = await ordersOf(diner);
      if (order) {
        expect(order.total).toBe(dish.price);
        expect(cart).toEqual([second.id]);
      } else {
        expect(codes([x, y])).toEqual(["CART_CHANGED"]);
        expect(cart).toEqual([dish.id, second.id]);
      }
    }
  });

  it("20 additions of one dish count as 20", async () => {
    const diner = await signIn();
    const results = await together(20, () => addToCart(db, diner, dish.id, 1, false, LUNCH));
    expect(codes(results)).toEqual([]);
    expect((await viewCart(db, diner, LUNCH)).items).toMatchObject([{ quantity: 20 }]);
  });

  it("dishes from different restaurants never end up in one cart", async () => {
    const other = rawDishes.find((d) => {
      const r = restaurantOf.get(d.restaurant_id)!;
      return r.id !== dish.restaurant_id && r.city === "Bengaluru" && r.is_open && r.open_hours.startsWith("10");
    })!;
    const diner = await signIn();
    for (let round = 0; round < 10; round++) {
      await clearCart(db, diner, LUNCH);
      const results = await together(6, (i) => addToCart(db, diner, i % 2 ? dish.id : other.id, 1, false, LUNCH));
      expect(new Set(codes(results))).toEqual(new Set(["CART_HAS_OTHER_RESTAURANT"]));
      expect((await viewCart(db, diner, LUNCH)).items).toMatchObject([{ quantity: 3 }]);
    }
  });

  it("one email gets one account", async () => {
    const email = `race-${crypto.randomUUID()}@example.test`;
    const profile = { diet: "veg" as const, allergens: [], city: "Pune", budget: null, address: "1 FC Road", position: null };
    const results = await together(6, () => register(db, email, "a long password", profile, LUNCH));
    expect(succeeded(results)).toHaveLength(1);
    expect(new Set(codes(results))).toEqual(new Set(["EMAIL_TAKEN"]));
    expect(await db.$count(users, eq(users.email, email))).toBe(1);
  });

  it("a rate limit lets through exactly its maximum", async () => {
    const { max } = RATE_LIMITS["eval-token"];
    const who = crypto.randomUUID();
    const results = await together(max + 40, () => limitRate(db, "eval-token", who, LUNCH));
    expect(succeeded(results)).toHaveLength(max);
    expect(codes(results)).toEqual(Array(40).fill("RATE_LIMITED"));
  });

  it("many people arriving at once don't block each other's limits", async () => {
    const results = await together(50, () => limitRate(db, "register", crypto.randomUUID(), new Date(LUNCH.getTime() + 86_400_000)));
    expect(codes(results)).toEqual([]);
  });

  it("cancelling many times cancels once", async () => {
    const diner = await signIn();
    const { orderId } = await placeOrder(db, diner, (await quote(db, diner, cheap, LUNCH)).confirmationId, false, LUNCH);
    const results = succeeded(await together(10, (i) => cancelOrder(db, diner.userId, orderId, new Date(LUNCH.getTime() + i * 1000))));
    expect(results).toHaveLength(10);
    expect(new Set(results.map((o) => o.history.at(-1)!.at.getTime())).size).toBe(1);
  });
});
