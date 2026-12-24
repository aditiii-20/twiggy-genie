import { z } from "zod";
import { ALLERGENS, VEG_TYPES, type Allergen } from "@/server/domain/catalog/vocabulary";

/**
 * The dataset gives local times but no time zone. These are facts about the cities, not guesses
 * about restaurants. A city missing here stops the load, so its hours are never misread.
 */
export const CITY_TIMEZONES: ReadonlyMap<string, string> = new Map(
  ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"].map((city) => [city, "Asia/Kolkata"]),
);

const name = z.string().min(1).refine((s) => s === s.trim(), "has leading or trailing spaces");
const rating = z.number().min(0).max(5).refine((n) => Math.abs(n * 10 - Math.round(n * 10)) < 1e-9, "has more than one decimal");
const hours = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/, "must look like 10:00-23:00");

// strictObject: a new or renamed column stops the load, so nobody discovers it later by accident.
const restaurantRow = z
  .strictObject({
    id: z.string().regex(/^R\d{3}$/),
    name,
    city: name.refine((c) => CITY_TIMEZONES.has(c), "has no known time zone; add it to CITY_TIMEZONES"),
    cuisine: name,
    description: z.string(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    rating,
    open_hours: hours,
    is_open: z.boolean(),
    price_band: z.int().min(1).max(4),
  })
  .refine((r) => r.open_hours.slice(0, 5) !== r.open_hours.slice(6), { path: ["open_hours"], error: "opens and closes at the same time" });

const dishRow = z
  .strictObject({
    id: z.string().regex(/^D\d{4}$/),
    restaurant_id: z.string(),
    name,
    veg_type: z.enum(VEG_TYPES),
    jain_friendly: z.boolean(),
    spice_level: z.int().min(0).max(5),
    // Missing or null is accepted, but recorded as "unknown". It is never read as "none".
    allergens: z.array(z.enum(ALLERGENS)).nullish().transform((v) => v ?? null),
    price: z.int().positive(),
    prep_minutes: z.int().positive(),
    rating,
  })
  .refine((d) => !d.jain_friendly || d.veg_type === "veg", { path: ["jain_friendly"], error: "is true for a dish that isn't veg" })
  .refine((d) => d.veg_type !== "egg" || !d.allergens || d.allergens.includes("egg"), {
    path: ["allergens"],
    error: "an egg dish must list egg",
  });

export type RestaurantRow = z.output<typeof restaurantRow>;
export type DishRow = Omit<z.output<typeof dishRow>, "allergens"> & { allergens: Allergen[] | null };

export interface Issue {
  file: "restaurants" | "dishes";
  /** The row's own id if it has one, otherwise its position. */
  row: string;
  message: string;
}

export interface Dataset {
  restaurants: RestaurantRow[];
  dishes: DishRow[];
}

export type ValidationResult =
  | { ok: true; dataset: Dataset; warnings: Issue[] }
  | { ok: false; errors: Issue[]; warnings: Issue[] };

const label = (row: unknown, index: number) =>
  typeof row === "object" && row !== null && "id" in row && typeof row.id === "string" ? `${row.id} (row ${index + 1})` : `row ${index + 1}`;

function parseRows<T>(file: Issue["file"], input: unknown, schema: z.ZodType<T>, errors: Issue[]): T[] {
  if (!Array.isArray(input)) {
    errors.push({ file, row: "file", message: "is not a list" });
    return [];
  }
  if (input.length === 0) errors.push({ file, row: "file", message: "is empty" });

  const firstSeen = new Map<string, number>();
  return input.flatMap((row: unknown, index) => {
    const id = typeof row === "object" && row !== null && "id" in row ? row.id : undefined;
    if (typeof id === "string") {
      const earlier = firstSeen.get(id);
      if (earlier === undefined) firstSeen.set(id, index);
      else errors.push({ file, row: label(row, index), message: `duplicate id, first used in row ${earlier + 1}` });
    }
    const result = schema.safeParse(row);
    if (result.success) return [result.data];
    for (const issue of result.error.issues) {
      errors.push({ file, row: label(row, index), message: [issue.path.join("."), issue.message].filter(Boolean).join(": ") });
    }
    return [];
  });
}

/** Checks everything and reports every problem at once. One error means nothing is loaded. */
export function validateDataset(input: { restaurants: unknown; dishes: unknown }): ValidationResult {
  const errors: Issue[] = [];
  const warnings: Issue[] = [];
  const restaurants = parseRows("restaurants", input.restaurants, restaurantRow, errors);
  const dishes: DishRow[] = parseRows("dishes", input.dishes, dishRow, errors);

  // Look ids up in the raw input: a dish isn't an orphan just because its restaurant has another fault.
  const restaurantIds = new Set(Array.isArray(input.restaurants) ? input.restaurants.map((r) => r?.id) : []);
  const withDishes = new Set<string>();
  for (const dish of dishes) {
    withDishes.add(dish.restaurant_id);
    if (!restaurantIds.has(dish.restaurant_id)) {
      errors.push({ file: "dishes", row: dish.id, message: `restaurant_id: ${dish.restaurant_id} does not exist` });
    }
    if (dish.allergens === null) warnings.push({ file: "dishes", row: dish.id, message: "allergens unknown: hidden from anyone with an allergy" });
    else if (new Set(dish.allergens).size !== dish.allergens.length) {
      errors.push({ file: "dishes", row: dish.id, message: "allergens: lists the same allergen twice" });
    }
  }
  for (const r of restaurants) if (!withDishes.has(r.id)) warnings.push({ file: "restaurants", row: r.id, message: "has no dishes" });

  return errors.length > 0 ? { ok: false, errors, warnings } : { ok: true, dataset: { restaurants, dishes }, warnings };
}
