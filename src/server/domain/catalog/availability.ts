import "server-only";
import { eq, inArray, or, sql, type SQL } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { cities, restaurants } from "@/server/db/schema";
import { DomainError } from "@/server/domain/errors";

export type ClosedReason = "NOT_ACCEPTING_ORDERS" | "CLOSED_TODAY" | "OUTSIDE_HOURS";

/**
 * "waived" exists for judging and test accounts only, and comes only from a verified token (see
 * identity/access.ts). It never changes what is reported about a restaurant, just whether an
 * order may go through. Everything not listed here still blocks the order, including is_open = false.
 */
export type OpeningHours = "enforced" | "waived";
const WAIVABLE: readonly ClosedReason[] = ["CLOSED_TODAY", "OUTSIDE_HOURS"];

/**
 * Why a restaurant can't take an order at `now`, or null if it can. The only definition of
 * availability: search, menus and ordering all use it. The query must join `cities`.
 *
 * - `is_open` must be true AND the local time must be inside the restaurant's own hours.
 * - Opening time is inclusive, closing time is not.
 * - After midnight, an 18:00-02:00 restaurant is still on the previous day's shift, so that is
 *   the day checked against `closed_days`.
 */
export function closedReason(now: Date): SQL<ClosedReason | null> {
  const local = sql`(${now.toISOString()}::timestamptz at time zone ${cities.timezone})`;
  const time = sql`${local}::time`;
  const { opensAt, closesAt, closedDays, isOpen } = restaurants;

  const overnight = sql`${closesAt} < ${opensAt}`;
  const shiftDate = sql`case when ${overnight} and ${time} < ${closesAt} then ${local} - interval '1 day' else ${local} end`;
  const inHours = sql`case when ${overnight}
    then ${time} >= ${opensAt} or ${time} < ${closesAt}
    else ${time} >= ${opensAt} and ${time} < ${closesAt} end`;

  return sql<ClosedReason | null>`(case
    when not ${isOpen} then 'NOT_ACCEPTING_ORDERS'
    when extract(isodow from ${shiftDate}) = any(${closedDays}) then 'CLOSED_TODAY'
    when not (${inHours}) then 'OUTSIDE_HOURS'
  end)`;
}

export const isTakingOrders = (now: Date): SQL<boolean> => sql<boolean>`(${closedReason(now)} is null)`;

/** The search condition: can this caller order from the restaurant now? */
export const canOrder = (now: Date, hours: OpeningHours): SQL =>
  hours === "waived" ? or(isTakingOrders(now), inArray(closedReason(now), [...WAIVABLE]))! : isTakingOrders(now);

/**
 * What callers are told about opening. Times are local to the restaurant. `takingOrders` is the
 * restaurant's real status; `canOrderNow` is the answer for the person asking, and differs only with test access.
 */
export const availabilityFields = (now: Date, hours: OpeningHours = "enforced") => ({
  canOrderNow: sql<boolean>`(${canOrder(now, hours)})`,
  takingOrders: isTakingOrders(now),
  closedReason: closedReason(now),
  opensAt: sql<string>`to_char(${restaurants.opensAt}, 'HH24:MI')`,
  closesAt: sql<string>`to_char(${restaurants.closesAt}, 'HH24:MI')`,
});

/**
 * The guard for ordering. Preview and place must both call it, inside their transaction:
 * a restaurant can close between the two. Returns the closure that was waived, so it can be recorded.
 */
export async function requireTakingOrders(
  db: Pick<Database, "select">,
  restaurantId: string,
  now: Date,
  hours: OpeningHours = "enforced",
): Promise<ClosedReason | null> {
  const [restaurant] = await db
    .select({ name: restaurants.name, ...availabilityFields(now) })
    .from(restaurants)
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(eq(restaurants.id, restaurantId));
  if (!restaurant) throw new DomainError("RESTAURANT_NOT_FOUND", `There is no restaurant ${restaurantId}.`);

  const { name, closedReason: reason, opensAt, closesAt } = restaurant;
  if (reason === null) return null;
  if (hours === "waived" && WAIVABLE.includes(reason)) return reason;
  const message = {
    NOT_ACCEPTING_ORDERS: `${name} isn't accepting orders.`,
    CLOSED_TODAY: `${name} is closed today.`,
    OUTSIDE_HOURS: `${name} is closed now. Its hours are ${opensAt} to ${closesAt}.`,
  }[reason];
  throw new DomainError("RESTAURANT_CLOSED", message, { reason, opensAt, closesAt });
}
