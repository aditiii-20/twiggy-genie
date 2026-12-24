import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { cartItems, dishAllergens, dishes, orderItems, orders } from "@/server/db/schema";
import { DIETS, type Diet } from "@/server/domain/catalog/vocabulary";
import { authenticate, issueEvalToken, type Diner } from "@/server/domain/identity/access";
import { addToCart, setQuantity, viewCart } from "@/server/domain/ordering/cart";
import { checkOrder } from "@/server/domain/ordering/checks";
import { cancelOrder, getOrder, listOrders } from "@/server/domain/ordering/lifecycle";
import { placeOrder, previewOrder } from "@/server/domain/ordering/orders";
import { india, loadedDatabase, mayEat, needs, quote, rawDishes, restaurantOf } from "./support";

const KEY = "a-test-only-key-that-is-long-enough-0123456789";
let handle: DatabaseHandle;
beforeAll(async () => void (handle = await loadedDatabase()), 60_000);
afterAll(() => handle.close());

// The same tests run for a customer at lunchtime and for a judge at 3 am, when everything is closed.
describe.each([
  { who: "customer, open restaurant", key: null, now: india("13:00") },
  { who: "judge, closed restaurant", key: KEY, now: india("03:00") },
])("$who", ({ key, now }) => {
  const signIn = async (diet: Diet = "nonveg", allergens: string[] = [], budget: number | null = null, city = "Bengaluru"): Promise<Diner> => {
    const { token } = await issueEvalToken(handle.db, { diet, allergens, city, budget }, key, KEY, now);
    return authenticate(handle.db, token, "bearer", KEY, now);
  };
  const one = (dishId: string, quantity = 1) => [{ dishId, quantity }];
  const later = (minutes: number) => new Date(now.getTime() + minutes * 60_000);
  const dish = rawDishes[0]!;

  it("diet and allergens decide which dishes can be ordered, exactly as the dataset says", async () => {
    // Two menus that between them hold every diet type and at least six allergens.
    const menus = ["R001", "R004", "R007"].flatMap((id) => rawDishes.filter((d) => d.restaurant_id === id));
    const outcomes = { allowed: 0, refused: 0 };
    for (const diet of DIETS) {
      for (const allergens of [[], ["dairy"], ["peanut", "tree_nut"], ["gluten", "egg", "soy"]]) {
        for (const id of new Set(menus.map((d) => d.restaurant_id))) {
          const diner = await signIn(diet, allergens, null, restaurantOf.get(id)!.city);
          for (const d of menus.filter((x) => x.restaurant_id === id)) {
            const result = await checkOrder(handle.db, diner, id, one(d.id), now).then(() => "allowed" as const, (e) => (expect(e.code).toBe("DISH_NOT_SAFE"), "refused" as const));
            expect(result, `${d.id} for ${diet} avoiding ${allergens}`).toBe(mayEat(d, diet, allergens) ? "allowed" : "refused");
            outcomes[result]++;
          }
        }
      }
    }
    expect(Math.min(outcomes.allowed, outcomes.refused)).toBeGreaterThan(100);
  }, 60_000);

  it("one unsafe dish blocks the whole order", async () => {
    const menu = rawDishes.filter((d) => d.restaurant_id === "R001");
    const bad = menu.find((d) => d.allergens.length > 0)!;
    const good = menu.find((d) => !d.allergens.some((a) => bad.allergens.includes(a)))!;
    const diner = await signIn("nonveg", bad.allergens);
    const refusal = { code: "DISH_NOT_SAFE", details: { dishIds: [bad.id] } };
    await expect(quote(handle.db, diner, [...one(good.id), ...one(bad.id)], now)).rejects.toMatchObject(refusal);
    // Even if it got into the cart some other way, preview catches it and the cart says so.
    await handle.db.insert(cartItems).values({ userId: diner.userId, dishId: bad.id, quantity: 1 });
    await expect(previewOrder(handle.db, diner, now)).rejects.toMatchObject(refusal);
    expect((await viewCart(handle.db, diner, now)).problem).toMatchObject(refusal);
  });

  it("unknown allergens and allergies we don't track block the order", async () => {
    const safe = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length === 0) ?? dish;
    await expect(quote(handle.db, await signIn("nonveg", ["sesame"]), one(safe.id), now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });

    const avoid = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"].find((a) => !safe.allergens.includes(a))!;
    const diner = await signIn("nonveg", [avoid]);
    await expect(quote(handle.db, diner, one(safe.id), now)).resolves.toBeDefined();
    await handle.db.update(dishes).set({ allergensDeclared: false }).where(eq(dishes.id, safe.id));
    await expect(quote(handle.db, diner, one(safe.id), now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });
    await handle.db.update(dishes).set({ allergensDeclared: true }).where(eq(dishes.id, safe.id));
  });

  it("a dish found to contain an allergen after the preview can't be placed", async () => {
    const clean = rawDishes.find((d) => d.restaurant_id === "R001" && !d.allergens.includes("peanut"))!;
    const diner = await signIn("nonveg", ["peanut"]);
    const { confirmationId } = await quote(handle.db, diner, one(clean.id), now);
    await handle.db.insert(dishAllergens).values({ dishId: clean.id, allergen: "peanut" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });
    await handle.db.delete(dishAllergens).where(eq(dishAllergens.dishId, clean.id));
    if (clean.allergens.length > 0) await handle.db.insert(dishAllergens).values(clean.allergens.map((allergen) => ({ dishId: clean.id, allergen })));
  });

  it("charges the menu price, and refuses if it changed after the preview", async () => {
    const diner = await signIn("nonveg", [], 1);
    const quoted = await quote(handle.db, diner, one(dish.id, 3), now);
    expect(quoted).toMatchObject({ total: dish.price * 3, overBudget: true, lines: [{ name: dish.name, unitPrice: dish.price, quantity: 3 }] });

    await handle.db.update(dishes).set({ price: dish.price + 1 }).where(eq(dishes.id, dish.id));
    await expect(placeOrder(handle.db, diner, quoted.confirmationId, false, now)).rejects.toMatchObject({ code: "PRICE_CHANGED" });
    await handle.db.update(dishes).set({ price: dish.price }).where(eq(dishes.id, dish.id));

    const order = await placeOrder(handle.db, diner, quoted.confirmationId, false, now);
    const items = await handle.db.select().from(orderItems).where(eq(orderItems.orderId, order.orderId));
    expect([order.total, items.length, items[0]?.unitPrice]).toEqual([dish.price * 3, 1, dish.price]);
  });

  it("repeating a call returns the same order, even after the confirmation expires", async () => {
    const diner = await signIn();
    const { confirmationId } = await quote(handle.db, diner, one(dish.id), now);
    const first = await placeOrder(handle.db, diner, confirmationId, false, now);
    const again = await placeOrder(handle.db, diner, confirmationId, false, later(60));
    expect([first.alreadyPlaced, again.alreadyPlaced, again.orderId]).toEqual([false, true, first.orderId]);
    expect(await listOrders(handle.db, diner.userId, now, { limit: 20, offset: 0 })).toHaveLength(1);
  });

  it("two confirmations of one cart make one order", async () => {
    const diner = await signIn();
    const first = await quote(handle.db, diner, one(dish.id), now);
    const second = await previewOrder(handle.db, diner, now);
    await placeOrder(handle.db, diner, second.confirmationId, false, now);
    await expect(placeOrder(handle.db, diner, first.confirmationId, false, now)).rejects.toMatchObject({ code: "CART_CHANGED" });
    expect(await viewCart(handle.db, diner, now)).toMatchObject({ items: [], total: 0, restaurant: null });
  });

  it("a cart changed after the preview must be previewed again", async () => {
    const diner = await signIn();
    const other = rawDishes[1]!;
    for (const change of [
      () => addToCart(handle.db, diner, dish.id, 1, false, now),
      () => addToCart(handle.db, diner, other.id, 1, false, now),
      () => setQuantity(handle.db, diner, dish.id, 1, now),
      () => setQuantity(handle.db, diner, dish.id, 0, now),
    ]) {
      const { confirmationId } = await quote(handle.db, diner, one(dish.id, 2), now);
      await change();
      await expect(placeOrder(handle.db, diner, confirmationId, false, now)).rejects.toMatchObject({ code: "CART_CHANGED" });
    }
  });

  it("an address, diet or allergy changed after the preview stops the order", async () => {
    const jainDish = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length > 0)!;
    const diner = await signIn();
    const { confirmationId } = await quote(handle.db, diner, one(jainDish.id), now);
    await expect(placeOrder(handle.db, { ...diner, address: "221B Baker Street" }, confirmationId, false, now)).rejects.toMatchObject({ code: "ADDRESS_CHANGED" });
    const allergic = { ...diner, needs: needs("nonveg", jainDish.allergens[0]!) };
    await expect(placeOrder(handle.db, allergic, confirmationId, false, now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, now)).resolves.toMatchObject({ alreadyPlaced: false });
  });

  it("if saving the order fails half way, nothing is saved, and trying again works", async () => {
    const diner = await signIn();
    const { confirmationId } = await quote(handle.db, diner, one(dish.id), now);
    await handle.db.execute(sql`alter table order_items add constraint simulated_failure check (false) not valid`);
    await expect(placeOrder(handle.db, diner, confirmationId, false, now)).rejects.toThrow();
    await handle.db.execute(sql`alter table order_items drop constraint simulated_failure`);
    expect(await handle.db.select().from(orders).where(eq(orders.userId, diner.userId))).toEqual([]);
    expect((await viewCart(handle.db, diner, now)).items).toHaveLength(1);
    await expect(placeOrder(handle.db, diner, confirmationId, false, now)).resolves.toMatchObject({ alreadyPlaced: false });
  });

  it("moves through every status in order, and never past DELIVERED", async () => {
    const diner = await signIn();
    const { confirmationId, etaMinutes } = await quote(handle.db, diner, one(dish.id), now);
    const { orderId } = await placeOrder(handle.db, diner, confirmationId, false, now);
    const at = async (minutes: number) => (await getOrder(handle.db, diner.userId, orderId, later(minutes))).status;
    expect(etaMinutes).toBeGreaterThan(dish.prep_minutes);
    expect(await Promise.all([0, 0.99, 1, 1.99, 2, dish.prep_minutes - 0.01, dish.prep_minutes, etaMinutes - 0.01, etaMinutes, 99999].map(at))).toEqual([
      "PLACED", "PLACED", "ACCEPTED", "ACCEPTED", "PREPARING", "PREPARING", "OUT_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERED",
    ]);
    const done = await getOrder(handle.db, diner.userId, orderId, later(etaMinutes));
    expect(done).toMatchObject({ minutesLeft: 0, canCancel: false });
    expect(done.history.map((h) => h.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
  });

  it("can be cancelled until the restaurant starts, and not after", async () => {
    const diner = await signIn();
    const order = async () => (await placeOrder(handle.db, diner, (await quote(handle.db, diner, one(dish.id), now)).confirmationId, false, now)).orderId;
    for (const minutes of [0, 1, 1.99]) {
      const id = await order();
      expect(await cancelOrder(handle.db, diner.userId, id, later(minutes))).toMatchObject({ status: "CANCELLED", canCancel: false, minutesLeft: 0 });
      // It stays cancelled, and a repeated cancel changes nothing.
      const again = await cancelOrder(handle.db, diner.userId, id, later(60));
      expect(again.history.at(-1)).toEqual({ status: "CANCELLED", at: later(minutes) });
      expect(again.history.map((h) => h.status)).not.toContain("PREPARING");
    }
    for (const [minutes, status] of [[2, "PREPARING"], [dish.prep_minutes, "OUT_FOR_DELIVERY"], [999, "DELIVERED"]] as const) {
      const id = await order();
      await expect(cancelOrder(handle.db, diner.userId, id, later(minutes))).rejects.toMatchObject({ code: "ORDER_NOT_CANCELLABLE", details: { status } });
      expect((await getOrder(handle.db, diner.userId, id, now)).status).toBe("PLACED");
    }
  });

  it("nobody can see or cancel another person's order", async () => {
    const [owner, stranger] = [await signIn(), await signIn()];
    const { confirmationId } = await quote(handle.db, owner, one(dish.id), now);
    const { orderId } = await placeOrder(handle.db, owner, confirmationId, false, now);
    await expect(getOrder(handle.db, stranger.userId, orderId, now)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    await expect(cancelOrder(handle.db, stranger.userId, orderId, now)).rejects.toMatchObject({ code: "ORDER_NOT_FOUND" });
    expect(await listOrders(handle.db, stranger.userId, now, { limit: 20, offset: 0 })).toEqual([]);
    expect((await getOrder(handle.db, owner.userId, orderId, now)).status).toBe("PLACED");
  });

  it("a confirmation expires after 10 minutes, and belongs to one person", async () => {
    const diner = await signIn();
    const { confirmationId } = await quote(handle.db, diner, one(dish.id), now);
    await expect(placeOrder(handle.db, await signIn(), confirmationId, false, now)).rejects.toMatchObject({ code: "CONFIRMATION_NOT_FOUND" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, later(10))).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, later(9))).resolves.toMatchObject({ status: "PLACED" });
  });

  it("asks again above 2,000 rupees, not at exactly 2,000", async () => {
    const diner = await signIn();
    const order = async (price: number, yes: boolean) => {
      await handle.db.update(dishes).set({ price }).where(eq(dishes.id, dish.id));
      const quoted = await quote(handle.db, diner, one(dish.id, 2), now);
      return placeOrder(handle.db, diner, quoted.confirmationId, yes, now);
    };
    await expect(order(1000, false)).resolves.toMatchObject({ total: 2000 });
    await expect(order(1001, false)).rejects.toMatchObject({ code: "HIGH_VALUE_NOT_CONFIRMED", details: { total: 2002 } });
    await expect(order(1001, true)).resolves.toMatchObject({ total: 2002 });
    await handle.db.update(dishes).set({ price: dish.price }).where(eq(dishes.id, dish.id));
  });

  it("refuses dishes from another menu, other cities, unknown restaurants and bad quantities", async () => {
    const diner = await signIn();
    const attempt = (restaurantId: string, lines: { dishId: string; quantity: number }[]) => checkOrder(handle.db, diner, restaurantId, lines, now);
    const elsewhere = rawDishes.find((d) => restaurantOf.get(d.restaurant_id)!.city === "Pune" && restaurantOf.get(d.restaurant_id)!.is_open && restaurantOf.get(d.restaurant_id)!.open_hours.startsWith("10"))!;
    await expect(attempt("R001", one(elsewhere.id))).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
    await expect(attempt(elsewhere.restaurant_id, one(elsewhere.id))).rejects.toMatchObject({ code: "OUTSIDE_DELIVERY_AREA" });
    await expect(attempt("R999", one(dish.id))).rejects.toMatchObject({ code: "RESTAURANT_NOT_FOUND" });
    for (const lines of [[], one(dish.id, 0), one(dish.id, -1), one(dish.id, 1.5), [...one(dish.id), ...one(dish.id)]]) {
      await expect(attempt("R001", lines)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
  });
});
