import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import type { Database } from "@/server/db/client";
import { dishes, restaurants, type QuotedLine } from "@/server/db/schema";
import { requireTakingOrders } from "@/server/domain/catalog/availability";
import { etaMinutes } from "@/server/domain/catalog/delivery";
import { isSafeFor } from "@/server/domain/catalog/safety";
import { DomainError } from "@/server/domain/errors";
import { openingHoursFor, type Diner } from "@/server/domain/identity/access";

export interface OrderLine {
  dishId: string;
  quantity: number;
}

/**
 * Every rule an order must pass. Adding to the cart, preview and placing all run it: in between, the
 * restaurant can close, a price can change, or a dish can turn out to contain an allergen.
 */
export async function checkOrder(db: Database, diner: Diner, restaurantId: string, lines: readonly OrderLine[], now: Date) {
  // First, so an unknown or closed restaurant is reported as that. Judging changes this one line only.
  const waivedClosure = await requireTakingOrders(db, restaurantId, now, openingHoursFor(diner));

  const ids = lines.map((l) => l.dishId);
  if (ids.length === 0) throw new DomainError("INVALID_INPUT", "An order needs at least one dish.");
  if (new Set(ids).size !== ids.length) throw new DomainError("INVALID_INPUT", "Each dish may appear only once. Use its quantity.");
  if (lines.some((l) => !Number.isInteger(l.quantity) || l.quantity < 1)) throw new DomainError("INVALID_INPUT", "Quantities must be whole numbers above zero.");

  const rows = await db
    .select({ id: dishes.id, name: dishes.name, price: dishes.price, prep: dishes.prepMinutes, eta: etaMinutes(diner.position), city: restaurants.city })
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
    prepMinutes: Math.max(...rows.map((r) => r.prep)),
    etaMinutes: Math.max(...rows.map((r) => r.eta)),
    waivedClosure,
  };
}
