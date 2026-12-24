import { sql } from "drizzle-orm";
import { boolean, check, doublePrecision, index, integer, jsonb, numeric, pgEnum, pgTable, primaryKey, smallint, text, time, timestamp, uuid } from "drizzle-orm/pg-core";
import { DIETS, VEG_TYPES } from "@/server/domain/catalog/vocabulary";

export const vegType = pgEnum("veg_type", VEG_TYPES);
export const diet = pgEnum("diet", DIETS);
/** How a token may be used: see identity/access.ts. */
export const tokenKind = pgEnum("token_kind", ["session", "assistant", "eval"]);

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

const instant = (name: string) => timestamp(name, { withTimezone: true });

export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Lower case. Empty for the test users made by /api/eval/token, who can't log in. */
    email: text("email").unique(),
    /** scrypt, with its own salt and settings. Never the password. */
    passwordHash: text("password_hash"),
    city: text("city").notNull().references(() => cities.name),
    address: text("address"),
    /** Optional exact position. Without it, ETAs use the middle of the city. */
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    diet: diet("diet").notNull(),
    /** Kept as given, including names we don't track: those make every dish unsafe, never none. */
    allergens: text("allergens").array().notNull(),
    budget: integer("budget"),
    createdAt: instant("created_at").notNull().defaultNow(),
  },
  (t) => [
    check("users_budget_positive", sql`${t.budget} > 0`),
    check("users_can_log_in_or_not", sql`(${t.email} is null) = (${t.passwordHash} is null)`),
    check("users_email_lower_case", sql`${t.email} = lower(${t.email})`),
    check("users_position_complete", sql`(${t.lat} is null) = (${t.lng} is null)`),
  ],
);

export const accessTokens = pgTable(
  "access_tokens",
  {
    /** SHA-256 of the token. The token itself is shown once and never stored. */
    tokenHash: text("token_hash").primaryKey(),
    /** Safe to show, unlike the token. Used to list and revoke. */
    id: uuid("id").notNull().unique().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    kind: tokenKind("kind").notNull(),
    label: text("label"),
    createdAt: instant("created_at").notNull().defaultNow(),
    /** Set only for judging tokens: the hash of the key that opened them. Changing the key ends them. */
    judgeKeyHash: text("judge_key_hash"),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [
    index("access_tokens_user_idx").on(t.userId),
    // A registered account can never hold judging access.
    check("access_tokens_only_eval_judges", sql`${t.judgeKeyHash} is null or ${t.kind} = 'eval'`),
  ],
);

/** One cart per person. Its row is also the lock that puts changes to the cart and ordering in a queue. */
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  /** One restaurant per cart. Empty when the cart is empty. */
  restaurantId: text("restaurant_id").references(() => restaurants.id, { onDelete: "set null" }),
});

export const cartItems = pgTable(
  "cart_items",
  {
    userId: uuid("user_id").notNull().references(() => carts.userId, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id, { onDelete: "cascade" }),
    quantity: smallint("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dishId] }), check("cart_items_quantity_range", sql`${t.quantity} between 1 and 50`)],
);

export interface QuotedLine {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}

/** What the user was shown and may say yes to. */
export const confirmations = pgTable(
  "confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    lines: jsonb("lines").$type<QuotedLine[]>().notNull(),
    total: integer("total").notNull(),
    address: text("address"),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("confirmations_user_idx").on(t.userId), check("confirmations_total_positive", sql`${t.total} > 0`)],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id").notNull().references(() => users.id),
    restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
    /** Unique, so one confirmation can never become two orders. */
    confirmationId: uuid("confirmation_id").notNull().unique().references(() => confirmations.id),
    total: integer("total").notNull(),
    etaMinutes: integer("eta_minutes").notNull(),
    /** Copied from the profile. Empty for test users, who have no address. */
    address: text("address"),
    /** Placed with judging access, whether or not the restaurant was open. */
    isTest: boolean("is_test").notNull(),
    /** Why the restaurant was closed, if judging access let the order through. */
    waivedClosure: text("waived_closure"),
    // The simulator's plan, fixed when the order is placed. Status is read from these and the
    // clock, so there is no background job, and it can never move backwards.
    placedAt: instant("placed_at").notNull(),
    acceptedAt: instant("accepted_at").notNull(),
    preparingAt: instant("preparing_at").notNull(),
    outForDeliveryAt: instant("out_for_delivery_at").notNull(),
    deliveredAt: instant("delivered_at").notNull(),
    cancelledAt: instant("cancelled_at"),
  },
  (t) => [
    index("orders_user_idx").on(t.userId),
    check("orders_total_positive", sql`${t.total} > 0`),
    check("orders_steps_in_order", sql`${t.placedAt} < ${t.acceptedAt} and ${t.acceptedAt} < ${t.preparingAt} and ${t.preparingAt} < ${t.outForDeliveryAt} and ${t.outForDeliveryAt} < ${t.deliveredAt}`),
    check("orders_cancelled_before_preparing", sql`${t.cancelledAt} < ${t.preparingAt}`),
    // Even a bug in our code can't store a customer's order for a closed restaurant.
    check("orders_only_tests_waive_hours", sql`${t.waivedClosure} is null or (${t.isTest} and ${t.waivedClosure} in ('OUTSIDE_HOURS', 'CLOSED_TODAY'))`),
  ],
);

export const orderItems = pgTable(
  "order_items",
  {
    orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
    dishId: text("dish_id").notNull().references(() => dishes.id),
    /** As they were when ordered. */
    name: text("name").notNull(),
    unitPrice: integer("unit_price").notNull(),
    quantity: smallint("quantity").notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.dishId] }), check("order_items_quantity_positive", sql`${t.quantity} > 0`)],
);

/** Counts requests per key and time window. In Postgres because serverless instances share no memory. */
export const rateLimits = pgTable(
  "rate_limits",
  {
    /** A rule name and a hash of who is asking. */
    key: text("key").primaryKey(),
    hits: integer("hits").notNull(),
    resetsAt: instant("resets_at").notNull(),
  },
  (t) => [index("rate_limits_resets_idx").on(t.resetsAt)],
);
