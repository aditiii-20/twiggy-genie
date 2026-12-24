import "server-only";
import { and, eq } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { confirmations, orderItems, orders } from "@/server/db/schema";
import { DomainError } from "@/server/domain/errors";
import type { Diner } from "@/server/domain/identity/access";
import { cartLines, emptyCart, lockCart } from "./cart";
import { checkOrder, type OrderLine } from "./checks";
import { DEMO_SPEED, getOrder, schedule } from "./lifecycle";

/** From the brief: above this, the user must be asked a second time. */
export const HIGH_VALUE_LIMIT = 2000;
const CONFIRMATION_LIFETIME_MS = 10 * 60 * 1000;

const sameLines = (a: readonly OrderLine[], b: readonly OrderLine[]) =>
  a.length === b.length && a.every((x) => b.some((y) => y.dishId === x.dishId && y.quantity === x.quantity));

/** Checks and prices the cart, and returns a confirmation id. Nothing is ordered yet. */
export async function previewOrder(db: Database, diner: Diner, now: Date) {
  return db.transaction(async (tx) => {
    const { restaurantId } = await lockCart(tx, diner.userId);
    if (restaurantId === null) throw new DomainError("CART_EMPTY", "Your cart is empty.");
    const checked = await checkOrder(tx, diner, restaurantId, await cartLines(tx, diner.userId), now);

    const { lines, total, etaMinutes, waivedClosure } = checked;
    const { userId, address } = diner;
    const expiresAt = new Date(now.getTime() + CONFIRMATION_LIFETIME_MS);
    const [confirmation] = await tx.insert(confirmations).values({ userId, restaurantId, lines, total, address, expiresAt }).returning({ id: confirmations.id });
    return {
      confirmationId: confirmation!.id,
      expiresAt,
      restaurantId,
      lines,
      total,
      etaMinutes,
      deliverTo: { city: diner.city, address },
      overBudget: diner.budget !== null && total > diner.budget,
      needsHighValueConfirmation: total > HIGH_VALUE_LIMIT,
      isTest: diner.judging,
      waivedClosure,
    };
  });
}

/**
 * Turns a confirmation the user has said yes to into an order, exactly once.
 *
 * The confirmation id is the idempotency key. Repeating a call, after a timeout say, returns the
 * order it already made. A second confirmation of the same cart can't order it again either,
 * because ordering empties the cart. It all happens in one transaction, or not at all.
 */
export async function placeOrder(db: Database, diner: Diner, confirmationId: string, highValueConfirmed: boolean, now: Date, simulationSpeed = 1) {
  return db.transaction(async (tx) => {
    const { userId } = diner;
    const cart = await lockCart(tx, userId); // a simultaneous call waits here
    const [confirmation] = await tx
      .select()
      .from(confirmations)
      .where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)));
    // Someone else's confirmation looks the same as one that doesn't exist.
    if (!confirmation) throw new DomainError("CONFIRMATION_NOT_FOUND", "There is no such confirmation. Preview the order again.");

    const [existing] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, confirmationId));
    if (existing) return { ...(await getOrder(tx, userId, existing.id, now)), alreadyPlaced: true };

    if (confirmation.expiresAt <= now) throw new DomainError("CONFIRMATION_EXPIRED", "The confirmation has expired. Preview the order again.");
    const { restaurantId, lines, address } = confirmation;
    if (cart.restaurantId !== restaurantId || !sameLines(lines, await cartLines(tx, userId))) {
      throw new DomainError("CART_CHANGED", "The cart has changed since the preview, or was already ordered. Preview it again.");
    }
    if (address !== diner.address) throw new DomainError("ADDRESS_CHANGED", "The delivery address has changed since the preview. Preview the order again.");

    const checked = await checkOrder(tx, diner, restaurantId, lines, now);
    if (checked.total !== confirmation.total) {
      throw new DomainError("PRICE_CHANGED", "Prices have changed. Preview the order again.", { was: confirmation.total, now: checked.total });
    }
    if (checked.total > HIGH_VALUE_LIMIT && !highValueConfirmed) {
      throw new DomainError("HIGH_VALUE_NOT_CONFIRMED", `The total is ₹${checked.total}. Ask the user again, because it is above ₹${HIGH_VALUE_LIMIT}.`, { total: checked.total });
    }

    const { total, etaMinutes, prepMinutes, waivedClosure } = checked;
    const [order] = await tx
      .insert(orders)
      .values({
        ...{ userId, restaurantId, confirmationId, total, etaMinutes, address, waivedClosure },
        ...schedule(now, prepMinutes, etaMinutes, diner.demo ? Math.max(DEMO_SPEED, simulationSpeed) : simulationSpeed),
        isTest: diner.judging,
      })
      .returning({ id: orders.id });
    await tx.insert(orderItems).values(checked.lines.map((l) => ({ ...l, orderId: order!.id })));
    await emptyCart(tx, userId);
    return { ...(await getOrder(tx, userId, order!.id, now)), alreadyPlaced: false };
  });
}
