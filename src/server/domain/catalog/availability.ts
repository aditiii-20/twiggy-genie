import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { dishes, restaurants } from "@/server/db/schema";

const INDIA_OFFSET_MS = 5.5 * 60 * 60 * 1000; // no daylight saving in India

/** "HH:MM:SS" in India, whatever time zone the server runs in. */
export function indiaTime(now: Date): string {
  return new Date(now.getTime() + INDIA_OFFSET_MS).toISOString().slice(11, 19);
}

/** Taking orders: not marked closed, and inside today's hours. Opening is inclusive, closing is not. */
export function isTakingOrders(now: Date): SQL<boolean> {
  const time = sql`${indiaTime(now)}::time`;
  const { opensAt, closesAt, isOpen } = restaurants;
  return sql<boolean>`(${isOpen} and case
    when ${opensAt} < ${closesAt} then ${time} >= ${opensAt} and ${time} < ${closesAt}
    else ${time} >= ${opensAt} or ${time} < ${closesAt}
  end)`;
}

export interface Position {
  lat: number;
  lng: number;
}

/** Assumption A2: straight-line distance at an average city speed. */
export const DELIVERY_SPEED_KMH = 20;
const EARTH_RADIUS_KM = 6371;

export function distanceKm(to: Position): SQL<number> {
  const { lat, lng } = restaurants;
  // Haversine. least() guards asin() against rounding just above 1.
  return sql<number>`(${2 * EARTH_RADIUS_KM}::float8 * asin(least(1, sqrt(
    power(sin(radians(${to.lat}::float8 - ${lat}) / 2), 2) +
    cos(radians(${lat})) * cos(radians(${to.lat}::float8)) * power(sin(radians(${to.lng}::float8 - ${lng}) / 2), 2)
  ))))`;
}

/** Whole minutes, rounded up. Filters and displays share it, so they can't disagree. */
export function etaMinutes(to: Position): SQL<number> {
  return sql<number>`(${dishes.prepMinutes} + ceil(${distanceKm(to)} / ${DELIVERY_SPEED_KMH}::float8 * 60))::int`;
}
