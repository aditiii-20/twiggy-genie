import "server-only";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { orderItems, orders, restaurants } from "@/server/db/schema";
import { DomainError } from "@/server/domain/errors";

/** The only path an order can take. CANCELLED can be reached only before PREPARING. */
const STEPS = [
  ["PLACED", "placedAt"],
  ["ACCEPTED", "acceptedAt"],
  ["PREPARING", "preparingAt"],
  ["OUT_FOR_DELIVERY", "outForDeliveryAt"],
  ["DELIVERED", "deliveredAt"],
] as const;

export type OrderStatus = (typeof STEPS)[number][0] | "CANCELLED";
type Schedule = Record<(typeof STEPS)[number][1], Date>;
type Order = typeof orders.$inferSelect;

export const DEMO_SPEED = 6;

/** The simulator: plans every step when the order is placed. `speed` 10 makes ten minutes take one. */
export function schedule(placedAt: Date, prepMinutes: number, etaMinutes: number, speed = 1): Schedule {
  const after = (minutes: number) => new Date(placedAt.getTime() + (minutes * 60_000) / speed);
  const ready = Math.max(prepMinutes, 3);
  return { placedAt, acceptedAt: after(1), preparingAt: after(2), outForDeliveryAt: after(ready), deliveredAt: after(Math.max(etaMinutes, ready + 1)) };
}

export function statusAt(order: Schedule & { cancelledAt: Date | null }, now: Date): OrderStatus {
  if (order.cancelledAt) return "CANCELLED";
  return STEPS.findLast(([, at]) => order[at] <= now)?.[0] ?? "PLACED";
}

function describe(order: Order, restaurantName: string, items: (typeof orderItems.$inferSelect)[], now: Date) {
  const status = statusAt(order, now);
  const until = order.cancelledAt ?? now;
  const history: { status: OrderStatus; at: Date }[] = STEPS.filter(([, at]) => order[at] <= until).map(([name, at]) => ({ status: name, at: order[at] }));
  if (order.cancelledAt) history.push({ status: "CANCELLED", at: order.cancelledAt });
  const finished = status === "CANCELLED" || status === "DELIVERED";
  return {
    orderId: order.id,
    status,
    history,
    minutesLeft: finished ? 0 : Math.max(1, Math.ceil((order.deliveredAt.getTime() - now.getTime()) / 60_000)),
    arrivesAt: finished ? null : order.deliveredAt,
    /** When the status will change by itself. null once it is final. */
    nextChangeAt: finished ? null : (STEPS.map(([, at]) => order[at]).find((at) => at > now) ?? null),
    canCancel: status === "PLACED" || status === "ACCEPTED",
    restaurant: { id: order.restaurantId, name: restaurantName },
    lines: items.map(({ dishId, name, quantity, unitPrice }) => ({ dishId, name, quantity, unitPrice })),
    total: order.total,
    address: order.address,
    isTest: order.isTest,
    waivedClosure: order.waivedClosure,
  };
}

async function read(db: Database, userId: string, now: Date, page: { limit: number; offset: number }, orderId?: string) {
  const rows = await db
    .select({ order: orders, name: restaurants.name })
    .from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), orderId === undefined ? undefined : eq(orders.id, orderId)))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(page.limit)
    .offset(page.offset);
  if (rows.length === 0) return [];
  const items = await db.select().from(orderItems).where(inArray(orderItems.orderId, rows.map((r) => r.order.id))).orderBy(orderItems.dishId);
  return rows.map((r) => describe(r.order, r.name, items.filter((i) => i.orderId === r.order.id), now));
}

/** Newest first. */
export const listOrders = (db: Database, userId: string, now: Date, page: { limit: number; offset: number }) => read(db, userId, now, page);

export async function getOrder(db: Database, userId: string, orderId: string, now: Date) {
  const [order] = await read(db, userId, now, { limit: 1, offset: 0 }, orderId);
  // The same answer for another person's order, so ids can't be probed.
  if (!order) throw new DomainError("ORDER_NOT_FOUND", "You have no such order.");
  return order;
}

/** Cancelling twice is harmless. The deadline is part of the update, so it can't be raced. */
export async function cancelOrder(db: Database, userId: string, orderId: string, now: Date) {
  await db
    .update(orders)
    .set({ cancelledAt: now })
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId), isNull(orders.cancelledAt), gt(orders.preparingAt, now)));
  const order = await getOrder(db, userId, orderId, now);
  if (order.status !== "CANCELLED") {
    throw new DomainError("ORDER_NOT_CANCELLABLE", "It's too late to cancel: the restaurant has started on this order.", { status: order.status });
  }
  return order;
}
