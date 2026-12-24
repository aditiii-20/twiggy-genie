import "server-only";
import { sql, type SQL } from "drizzle-orm";
import { dishes, restaurants } from "@/server/db/schema";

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
