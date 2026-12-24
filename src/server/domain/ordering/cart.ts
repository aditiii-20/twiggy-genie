import "server-only";
import { and, eq } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { cartItems, carts, cities, dishes, restaurants } from "@/server/db/schema";
import { availabilityFields } from "@/server/domain/catalog/availability";
import { DomainError } from "@/server/domain/errors";
import { openingHoursFor, type Diner } from "@/server/domain/identity/access";
import { checkOrder } from "./checks";

export const MAX_QUANTITY = 50;
const MAX_DISHES = 30;

/**
 * Locks this person's cart until the transaction ends. Everything that changes a cart, and
 * placing an order, starts here, so simultaneous requests take turns. Call it before any other
 * lock: one fixed order means no deadlocks.
 */
export async function lockCart(tx: Database, userId: string) {
  await tx.insert(carts).values({ userId }).onConflictDoNothing();
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  return cart!;
}

export const cartLines = (db: Database, userId: string) =>
  db
    .select({ dishId: cartItems.dishId, name: dishes.name, quantity: cartItems.quantity, unitPrice: dishes.price })
    .from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.userId, userId))
    .orderBy(cartItems.dishId);

export async function emptyCart(tx: Database, userId: string): Promise<void> {
  await tx.delete(cartItems).where(eq(cartItems.userId, userId));
  await tx.update(carts).set({ restaurantId: null }).where(eq(carts.userId, userId));
}

/** Current prices, plus the first thing that would stop this cart from being ordered now. */
export async function viewCart(db: Database, diner: Diner, now: Date) {
  const [found] = await db
    .select({ id: restaurants.id, name: restaurants.name, ...availabilityFields(now, openingHoursFor(diner)) })
    .from(carts)
    .innerJoin(restaurants, eq(restaurants.id, carts.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(eq(carts.userId, diner.userId));
  const items = found ? await cartLines(db, diner.userId) : [];
  if (!found || items.length === 0) return { restaurant: null, items: [], total: 0, overBudget: false, problem: null };

  // The profile may have changed since these dishes were added, or the restaurant may have closed.
  const problem = await checkOrder(db, diner, found.id, items, now).then(
    () => null,
    (error: unknown) => {
      if (!(error instanceof DomainError)) throw error;
      return { code: error.code, message: error.message, details: error.details };
    },
  );
  const total = items.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0);
  return { restaurant: found, items, total, overBudget: diner.budget !== null && total > diner.budget, problem };
}

export async function addToCart(db: Database, diner: Diner, dishId: string, quantity: number, replaceCart: boolean, now: Date, expectedRestaurantId?: string) {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, diner.userId);
    const [dish] = await tx.select({ restaurantId: dishes.restaurantId }).from(dishes).where(eq(dishes.id, dishId));
    if (!dish) throw new DomainError("DISH_NOT_FOUND", `There is no dish ${dishId}.`, { dishIds: [dishId] });
    const { restaurantId } = dish;
    if (expectedRestaurantId !== undefined && expectedRestaurantId !== restaurantId) {
      throw new DomainError("DISH_NOT_FOUND", `${dishId} isn't on the menu of ${expectedRestaurantId}.`, { dishIds: [dishId] });
    }

    await checkOrder(tx, diner, restaurantId, [{ dishId, quantity }], now);

    if (cart.restaurantId !== null && cart.restaurantId !== restaurantId) {
      if (!replaceCart) {
        throw new DomainError("CART_HAS_OTHER_RESTAURANT", "Your cart has dishes from another restaurant. Empty it, or replace it.", { restaurantId: cart.restaurantId });
      }
      await emptyCart(tx, diner.userId);
    }

    const current = await cartLines(tx, diner.userId);
    const wanted = (current.find((i) => i.dishId === dishId)?.quantity ?? 0) + quantity;
    if (wanted > MAX_QUANTITY) throw new DomainError("INVALID_INPUT", `At most ${MAX_QUANTITY} of one dish.`);
    if (current.length >= MAX_DISHES && !current.some((i) => i.dishId === dishId)) throw new DomainError("INVALID_INPUT", `At most ${MAX_DISHES} different dishes.`);

    await tx
      .insert(cartItems)
      .values({ userId: diner.userId, dishId, quantity: wanted })
      .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity: wanted } });
    await tx.update(carts).set({ restaurantId }).where(eq(carts.userId, diner.userId));
    return viewCart(tx, diner, now);
  });
}

/** Zero removes the dish. Safety isn't checked here because nothing new is added; preview checks it all. */
export async function setQuantity(db: Database, diner: Diner, dishId: string, quantity: number, now: Date) {
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > MAX_QUANTITY) throw new DomainError("INVALID_INPUT", `Quantity must be 0 to ${MAX_QUANTITY}.`);
  return db.transaction(async (tx) => {
    await lockCart(tx, diner.userId);
    const item = and(eq(cartItems.userId, diner.userId), eq(cartItems.dishId, dishId));
    const changed =
      quantity === 0
        ? await tx.delete(cartItems).where(item).returning({ dishId: cartItems.dishId })
        : await tx.update(cartItems).set({ quantity }).where(item).returning({ dishId: cartItems.dishId });
    if (changed.length === 0) throw new DomainError("DISH_NOT_IN_CART", `${dishId} isn't in your cart.`);
    if ((await cartLines(tx, diner.userId)).length === 0) await emptyCart(tx, diner.userId);
    return viewCart(tx, diner, now);
  });
}

export async function clearCart(db: Database, diner: Diner, now: Date) {
  return db.transaction(async (tx) => {
    await lockCart(tx, diner.userId);
    await emptyCart(tx, diner.userId);
    return viewCart(tx, diner, now);
  });
}
