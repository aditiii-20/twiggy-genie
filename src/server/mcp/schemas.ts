import "server-only";
import { z } from "zod";
import { ALLERGENS, DIETS, VEG_TYPES } from "@/server/domain/catalog/vocabulary";

// ---- Input fields that several tools share

export const restaurantId = z.string().trim().min(1).max(20).describe('Restaurant id, for example "R001".');
export const dishId = z.string().trim().min(1).max(20).describe('Dish id, for example "D0001". Use ids from search_restaurants or get_menu, never a name.');
export const avoidAllergens = z
  .array(z.string().trim().min(1).max(40))
  .max(20)
  .optional()
  .describe('Extra allergens to avoid for this request, for example ["peanut"]. The allergies in the user\'s profile always apply and can\'t be removed.');
export const dishFilters = {
  dish: z.string().trim().min(1).max(100).optional().describe('Words in the dish name, in any order, for example "paneer biryani". Not a category: for desserts or Chinese food use cuisine.'),
  veg_type: z.enum(VEG_TYPES).optional().describe("Only this kind of dish. The user's diet already applies without it."),
  min_spice: z.number().int().min(0).max(5).optional().describe("0 is not spicy, 5 is very spicy. Use 3 or more for spicy."),
  max_spice: z.number().int().min(0).max(5).optional().describe("Use 1 or less for mild."),
  max_price: z.number().positive().max(1_000_000).optional().describe("Highest price of one dish, in rupees."),
};

// ---- Output

/** Described on the inside, which makes Zod write `anyOf`. Its shorter form, a list of types, is rejected by some assistants. */
export const address = z.string().describe("From the user's profile. null for a test user without one.").nullable();
const whole = z.number().int();
const allergens = z.array(z.enum(ALLERGENS)).nullable().describe('null means unknown. It never means "none".');
const closedReason = z.enum(["NOT_ACCEPTING_ORDERS", "CLOSED_TODAY", "OUTSIDE_HOURS"]).nullable();

export const notices = z.array(z.object({ code: z.string(), message: z.string(), allergens: z.array(z.string()).optional(), dishes: whole.optional() })).describe("Things to tell the user, such as why a result is empty.");
export const applied = z.object({ diet: z.enum(DIETS).nullable(), avoided_allergens: z.array(z.enum(ALLERGENS)) }).describe("The safety rules that were applied.");

const opening = {
  can_order_now: z.boolean().describe("Whether this user can order from it now. Go by this."),
  taking_orders: z.boolean().describe("The restaurant's own status. With test access, can_order_now can be true when this is false."),
  closed_reason: closedReason, opens_at: z.string(), closes_at: z.string(),
};

export const dish = z.object({
  dish_id: z.string(),
  name: z.string(),
  price: whole.describe("Rupees."),
  veg_type: z.enum(VEG_TYPES),
  jain_friendly: z.boolean(),
  spice_level: whole,
  allergens,
  rating: z.number(),
  prep_minutes: whole,
});
export const restaurant = z.object({ restaurant_id: z.string(), name: z.string(), cuisine: z.string(), rating: z.number(), ...opening });

const line = z.object({ dish_id: z.string(), name: z.string(), quantity: whole, unit_price: whole });
export const lines = z.array(line);

export const cart = z.object({
  restaurant: z.object({ restaurant_id: z.string(), name: z.string(), ...opening }).nullable(),
  items: lines,
  total: whole.describe("Rupees."),
  over_budget: z.boolean().describe("The total is above the budget in the user's profile. Tell them."),
  problem: z.object({ code: z.string(), message: z.string() }).nullable().describe("What would stop this cart from being ordered now."),
  notices,
});

const status = z.enum(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"]);
export const order = z.object({
  order_id: z.string(),
  status,
  history: z.array(z.object({ status, at: z.string() })),
  minutes_left: whole.describe("Until delivery."),
  can_cancel: z.boolean(),
  restaurant: z.object({ restaurant_id: z.string(), name: z.string() }),
  items: lines,
  total: whole.describe("Rupees."),
  address,
  is_test: z.boolean(),
});
