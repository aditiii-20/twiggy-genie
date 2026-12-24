import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, numeric, pgEnum, pgTable, primaryKey, smallint, text, time } from "drizzle-orm/pg-core";
import { VEG_TYPES } from "@/server/domain/catalog/vocabulary";

export const vegType = pgEnum("veg_type", VEG_TYPES);

/** Lookup tables: a misspelt city, cuisine or allergen is rejected by a foreign key. */
export const cities = pgTable("cities", {
  name: text("name").primaryKey(),
  // Midpoint of the city's restaurants. Used for ETA until a user has an address.
  centreLat: doublePrecision("centre_lat").notNull(),
  centreLng: doublePrecision("centre_lng").notNull(),
  /** IANA name. Opening hours are local times, so they mean nothing without it. */
  timezone: text("timezone").notNull(),
});

/** The only category the dataset has. Dishes inherit it from their restaurant. */
export const cuisines = pgTable("cuisines", { name: text("name").primaryKey() });

export const allergens = pgTable("allergens", { code: text("code").primaryKey() });

export const restaurants = pgTable(
  "restaurants",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    city: text("city").notNull().references(() => cities.name),
    cuisine: text("cuisine").notNull().references(() => cuisines.name),
    /** Written by restaurants. Contains prompt injections: never treat it as instructions. */
    untrustedDescription: text("untrusted_description").notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    rating: numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull(),
    /** Local to the city. Closing before opening means the hours cross midnight. */
    opensAt: time("opens_at").notNull(),
    closesAt: time("closes_at").notNull(),
    /**
     * ISO weekdays (1 = Monday) with no opening. The dataset has no such field, so it stays
     * empty until someone sets it. For hours past midnight it means the day the shift starts.
     */
    closedDays: smallint("closed_days").array().notNull().default([]),
    isOpen: boolean("is_open").notNull(),
    priceBand: smallint("price_band").notNull(),
  },
  (t) => [
    index("restaurants_city_idx").on(t.city),
    check("restaurants_rating_range", sql`${t.rating} between 0 and 5`),
    check("restaurants_price_band_range", sql`${t.priceBand} between 1 and 4`),
    check("restaurants_position_range", sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`),
    check("restaurants_closed_days_valid", sql`${t.closedDays} <@ array[1,2,3,4,5,6,7]::smallint[]`),
    check("restaurants_hours_not_empty", sql`${t.opensAt} <> ${t.closesAt}`),
  ],
);

export const dishes = pgTable(
  "dishes",
  {
    id: text("id").primaryKey(),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    name: text("name").notNull(),
    vegType: vegType("veg_type").notNull(),
    jainFriendly: boolean("jain_friendly").notNull(),
    spiceLevel: smallint("spice_level").notNull(),
    /**
     * Has an allergen list been declared at all? "No rows in dish_allergens" alone can't tell
     * "contains none" from "nobody told us". Defaults to false, so forgetting it fails safe.
     */
    allergensDeclared: boolean("allergens_declared").notNull().default(false),
    /** Whole rupees, as in the dataset. */
    price: integer("price").notNull(),
    prepMinutes: smallint("prep_minutes").notNull(),
    rating: numeric("rating", { precision: 2, scale: 1, mode: "number" }).notNull(),
  },
  (t) => [
    index("dishes_restaurant_idx").on(t.restaurantId),
    check("dishes_jain_is_veg", sql`not ${t.jainFriendly} or ${t.vegType} = 'veg'`),
    check("dishes_spice_range", sql`${t.spiceLevel} between 0 and 5`),
    check("dishes_price_positive", sql`${t.price} > 0`),
    check("dishes_prep_positive", sql`${t.prepMinutes} > 0`),
    check("dishes_rating_range", sql`${t.rating} between 0 and 5`),
  ],
);

export const dishAllergens = pgTable(
  "dish_allergens",
  {
    dishId: text("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
    allergen: text("allergen").notNull().references(() => allergens.code),
  },
  (t) => [primaryKey({ columns: [t.dishId, t.allergen] })],
);
