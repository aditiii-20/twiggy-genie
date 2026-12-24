import "server-only";
import { and, count, desc, eq, isNull, max, sql } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { cities, dishes, orderItems, orders, restaurants } from "@/server/db/schema";
import { canOrder } from "@/server/domain/catalog/availability";
import { isSafeFor } from "@/server/domain/catalog/safety";
import { openingHoursFor, type Diner } from "@/server/domain/identity/access";

/**
 * What this person orders most, for "my usual". It is a memory, not a permission: ordering it again
 * goes through the cart, a preview and a yes like anything else. Safety is judged by today's profile,
 * so an old favourite with a new allergen is marked as not orderable.
 */
export async function usualDishes(db: Database, diner: Diner, now: Date, limit = 5) {
  return db
    .select({
      dishId: dishes.id,
      name: dishes.name,
      restaurantId: restaurants.id,
      restaurant: restaurants.name,
      timesOrdered: count(),
      canOrderNow: sql<boolean>`(${eq(restaurants.city, diner.city)} and ${canOrder(now, openingHoursFor(diner))} and ${isSafeFor(db, diner.needs)})`,
    })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .innerJoin(dishes, eq(dishes.id, orderItems.dishId))
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .innerJoin(cities, eq(cities.name, restaurants.city))
    .where(and(eq(orders.userId, diner.userId), isNull(orders.cancelledAt)))
    .groupBy(dishes.id, restaurants.id, cities.name)
    .orderBy(desc(count()), desc(max(orders.placedAt)), dishes.id)
    .limit(limit);
}
