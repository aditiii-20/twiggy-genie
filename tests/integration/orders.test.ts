import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { dishAllergens, dishes, orderItems, orders } from "@/server/db/schema";
import { DIETS, type Diet } from "@/server/domain/catalog/vocabulary";
import { authenticate, issueToken, type Diner } from "@/server/domain/identity/access";
import { placeOrder, previewOrder } from "@/server/domain/ordering/orders";
import { india, loadedDatabase, mayEat, rawDishes, restaurantOf } from "./support";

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
    const { token } = await issueToken(handle.db, { diet, allergens, city, budget }, key, KEY, now);
    return authenticate(handle.db, token, KEY, now);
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
            const result = await previewOrder(handle.db, diner, id, one(d.id), now).then(() => "allowed" as const, (e) => (expect(e.code).toBe("DISH_NOT_SAFE"), "refused" as const));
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
    await expect(previewOrder(handle.db, diner, "R001", [...one(good.id), ...one(bad.id)], now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE", details: { dishIds: [bad.id] } });
  });

  it("unknown allergens and allergies we don't track block the order", async () => {
    const safe = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length === 0) ?? dish;
    await expect(previewOrder(handle.db, await signIn("nonveg", ["sesame"]), "R001", one(safe.id), now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });

    const avoid = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"].find((a) => !safe.allergens.includes(a))!;
    const diner = await signIn("nonveg", [avoid]);
    await expect(previewOrder(handle.db, diner, "R001", one(safe.id), now)).resolves.toBeDefined();
    await handle.db.update(dishes).set({ allergensDeclared: false }).where(eq(dishes.id, safe.id));
    await expect(previewOrder(handle.db, diner, "R001", one(safe.id), now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });
    await handle.db.update(dishes).set({ allergensDeclared: true }).where(eq(dishes.id, safe.id));
  });

  it("a dish found to contain an allergen after the preview can't be placed", async () => {
    const clean = rawDishes.find((d) => d.restaurant_id === "R001" && !d.allergens.includes("peanut"))!;
    const diner = await signIn("nonveg", ["peanut"]);
    const { confirmationId } = await previewOrder(handle.db, diner, "R001", one(clean.id), now);
    await handle.db.insert(dishAllergens).values({ dishId: clean.id, allergen: "peanut" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, now)).rejects.toMatchObject({ code: "DISH_NOT_SAFE" });
    await handle.db.delete(dishAllergens).where(eq(dishAllergens.dishId, clean.id));
    if (clean.allergens.length > 0) await handle.db.insert(dishAllergens).values(clean.allergens.map((allergen) => ({ dishId: clean.id, allergen })));
  });

  it("charges the menu price, and refuses if it changed after the preview", async () => {
    const diner = await signIn("nonveg", [], 1);
    const quote = await previewOrder(handle.db, diner, "R001", one(dish.id, 3), now);
    expect(quote).toMatchObject({ total: dish.price * 3, overBudget: true, lines: [{ name: dish.name, unitPrice: dish.price, quantity: 3 }] });

    await handle.db.update(dishes).set({ price: dish.price + 1 }).where(eq(dishes.id, dish.id));
    await expect(placeOrder(handle.db, diner, quote.confirmationId, false, now)).rejects.toMatchObject({ code: "PRICE_CHANGED" });
    await handle.db.update(dishes).set({ price: dish.price }).where(eq(dishes.id, dish.id));

    const order = await placeOrder(handle.db, diner, quote.confirmationId, false, now);
    const items = await handle.db.select().from(orderItems).where(eq(orderItems.orderId, order.orderId));
    expect([order.total, items.length, items[0]?.unitPrice]).toEqual([dish.price * 3, 1, dish.price]);
  });

  it("one confirmation makes one order, even with simultaneous attempts", async () => {
    const diner = await signIn();
    const { confirmationId } = await previewOrder(handle.db, diner, "R001", one(dish.id), now);
    const results = await Promise.allSettled(Array.from({ length: 5 }, () => placeOrder(handle.db, diner, confirmationId, false, now)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const [order] = await handle.db.select().from(orders).where(eq(orders.confirmationId, confirmationId));
    for (const r of results) if (r.status === "rejected") expect(r.reason).toMatchObject({ code: "CONFIRMATION_USED", details: { orderId: order!.id } });
  });

  it("a confirmation expires after 10 minutes, and belongs to one person", async () => {
    const diner = await signIn();
    const { confirmationId } = await previewOrder(handle.db, diner, "R001", one(dish.id), now);
    await expect(placeOrder(handle.db, await signIn(), confirmationId, false, now)).rejects.toMatchObject({ code: "CONFIRMATION_NOT_FOUND" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, later(10))).rejects.toMatchObject({ code: "CONFIRMATION_EXPIRED" });
    await expect(placeOrder(handle.db, diner, confirmationId, false, later(9))).resolves.toMatchObject({ status: "PLACED" });
  });

  it("asks again above 2,000 rupees, not at exactly 2,000", async () => {
    const diner = await signIn();
    const order = async (price: number, yes: boolean) => {
      await handle.db.update(dishes).set({ price }).where(eq(dishes.id, dish.id));
      const quote = await previewOrder(handle.db, diner, "R001", one(dish.id, 2), now);
      return placeOrder(handle.db, diner, quote.confirmationId, yes, now);
    };
    await expect(order(1000, false)).resolves.toMatchObject({ total: 2000 });
    await expect(order(1001, false)).rejects.toMatchObject({ code: "HIGH_VALUE_NOT_CONFIRMED", details: { total: 2002 } });
    await expect(order(1001, true)).resolves.toMatchObject({ total: 2002 });
    await handle.db.update(dishes).set({ price: dish.price }).where(eq(dishes.id, dish.id));
  });

  it("refuses dishes from another menu, other cities, unknown restaurants and bad quantities", async () => {
    const diner = await signIn();
    const attempt = (restaurantId: string, lines: { dishId: string; quantity: number }[]) => previewOrder(handle.db, diner, restaurantId, lines, now);
    const elsewhere = rawDishes.find((d) => restaurantOf.get(d.restaurant_id)!.city === "Pune" && restaurantOf.get(d.restaurant_id)!.is_open && restaurantOf.get(d.restaurant_id)!.open_hours.startsWith("10"))!;
    await expect(attempt("R001", one(elsewhere.id))).rejects.toMatchObject({ code: "DISH_NOT_FOUND" });
    await expect(attempt(elsewhere.restaurant_id, one(elsewhere.id))).rejects.toMatchObject({ code: "OUTSIDE_DELIVERY_AREA" });
    await expect(attempt("R999", one(dish.id))).rejects.toMatchObject({ code: "RESTAURANT_NOT_FOUND" });
    for (const lines of [[], one(dish.id, 0), one(dish.id, -1), one(dish.id, 1.5), [...one(dish.id), ...one(dish.id)]]) {
      await expect(attempt("R001", lines)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    }
  });
});
