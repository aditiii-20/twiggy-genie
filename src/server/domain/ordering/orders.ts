import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { confirmations, dishes, orderItems, orders, restaurants, type QuotedLine } from "@/server/db/schema";
import { requireTakingOrders } from "@/server/domain/catalog/availability";
import { etaMinutes } from "@/server/domain/catalog/delivery";
import { isSafeFor } from "@/server/domain/catalog/safety";
import { DomainError } from "@/server/domain/errors";
import { openingHoursFor, type Diner } from "@/server/domain/identity/access";

export interface OrderLine {
  dishId: string;
  quantity: number;
}

/** From the brief: above this, the user must be asked a second time. */
export const HIGH_VALUE_LIMIT = 2000;
const CONFIRMATION_LIFETIME_MS = 10 * 60 * 1000;

/**
 * Every rule an order must pass. Preview and place both run all of it: between the two, the
 * restaurant can close, a price can change, or a dish can turn out to contain an allergen.
 */
async function checkOrder(db: Database, diner: Diner, restaurantId: string, lines: readonly OrderLine[], now: Date) {
  // First, so an unknown or closed restaurant is reported as that. Judging changes this one line only.
  const waivedClosure = await requireTakingOrders(db, restaurantId, now, openingHoursFor(diner));

  const ids = lines.map((l) => l.dishId);
  if (ids.length === 0) throw new DomainError("INVALID_INPUT", "An order needs at least one dish.");
  if (new Set(ids).size !== ids.length) throw new DomainError("INVALID_INPUT", "Each dish may appear only once. Use its quantity.");
  if (lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) throw new DomainError("INVALID_INPUT", "Quantities must be whole numbers above zero.");

  const rows = await db
    .select({ id: dishes.id, name: dishes.name, price: dishes.price, eta: etaMinutes(diner.position), city: restaurants.city })
    .from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(inArray(dishes.id, ids), eq(dishes.restaurantId, restaurantId)));
  const menu = new Map(rows.map((r) => [r.id, r]));

  const missing = ids.filter((id) => !menu.has(id));
  if (missing.length > 0) throw new DomainError("DISH_NOT_FOUND", `Not on this restaurant's menu: ${missing.join(", ")}.`, { dishIds: missing });
  if (rows.some((r) => r.city !== diner.city)) throw new DomainError("OUTSIDE_DELIVERY_AREA", `That restaurant doesn't deliver to ${diner.city}.`);

  const safe = await db.select({ id: dishes.id }).from(dishes).where(and(inArray(dishes.id, ids), isSafeFor(db, diner.needs)));
  const unsafe = ids.filter((id) => !safe.some((s) => s.id === id));
  if (unsafe.length > 0) {
    const names = unsafe.map((id) => menu.get(id)!.name).join(", ");
    throw new DomainError("DISH_NOT_SAFE", `Can't order ${names}: it conflicts with your diet or allergies, or its allergens are unknown.`, { dishIds: unsafe });
  }

  const quoted: QuotedLine[] = lines.map(({ dishId, quantity }) => {
    const { name, price } = menu.get(dishId)!;
    return { dishId, name, quantity, unitPrice: price };
  });
  return {
    lines: quoted,
    total: quoted.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0),
    etaMinutes: Math.max(...rows.map((r) => r.eta)),
    waivedClosure,
  };
}

/** Prices the order and returns a confirmation id. Nothing is ordered yet. */
export async function previewOrder(db: Database, diner: Diner, restaurantId: string, lines: readonly OrderLine[], now: Date) {
  const checked = await checkOrder(db, diner, restaurantId, lines, now);
  const expiresAt = new Date(now.getTime() + CONFIRMATION_LIFETIME_MS);
  const [confirmation] = await db
    .insert(confirmations)
    .values({ userId: diner.userId, restaurantId, lines: checked.lines, total: checked.total, expiresAt })
    .returning({ id: confirmations.id });
  return {
    confirmationId: confirmation!.id,
    expiresAt,
    restaurantId,
    ...checked,
    isTest: diner.judging,
    overBudget: diner.budget !== null && checked.total > diner.budget,
    needsHighValueConfirmation: checked.total > HIGH_VALUE_LIMIT,
  };
}

/** Turns a confirmation the user has said yes to into an order, exactly once. */
export async function placeOrder(db: Database, diner: Diner, confirmationId: string, highValueConfirmed: boolean, now: Date) {
  return db.transaction(async (tx) => {
    // The lock makes a second, simultaneous call wait here, and then find the order.
    const [confirmation] = await tx
      .select()
      .from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, diner.userId)))
      .for("update");
    // Someone else's confirmation looks the same as one that doesn't exist.
    if (!confirmation) throw new DomainError("CONFIRMATION_NOT_FOUND", "There is no such confirmation. Preview the order again.");

    const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, confirmationId));
    if (existing) throw new DomainError("CONFIRMATION_USED", "This confirmation has already been used.", { orderId: existing.id });
    if (confirmation.expiresAt <= now) throw new DomainError("CONFIRMATION_EXPIRED", "The confirmation has expired. Preview the order again.");

    const { restaurantId } = confirmation;
    const checked = await checkOrder(tx, diner, restaurantId, confirmation.lines, now);
    if (checked.total !== confirmation.total) {
      throw new DomainError("PRICE_CHANGED", "Prices have changed. Preview the order again.", { was: confirmation.total, now: checked.total });
    }
    if (checked.total > HIGH_VALUE_LIMIT && !highValueConfirmed) {
      throw new DomainError("HIGH_VALUE_NOT_CONFIRMED", `The total is ₹${checked.total}. Ask the user again, because it is above ₹${HIGH_VALUE_LIMIT}.`, { total: checked.total });
    }

    const { total, etaMinutes, waivedClosure } = checked;
    const [order] = await tx
      .insert(orders)
      .values({ userId: diner.userId, restaurantId, confirmationId, total, etaMinutes, isTest: diner.judging, waivedClosure, placedAt: now })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(checked.lines.map((l) => ({ ...l, orderId: order!.id })));
    return { orderId: order!.id, status: "PLACED" as const, restaurantId, ...checked, isTest: diner.judging };
  });
}
