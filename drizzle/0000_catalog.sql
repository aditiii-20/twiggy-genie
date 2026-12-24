CREATE TYPE "public"."veg_type" AS ENUM('veg', 'egg', 'nonveg');--> statement-breakpoint
CREATE TABLE "allergens" (
	"code" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cities" (
	"name" text PRIMARY KEY NOT NULL,
	"centre_lat" double precision NOT NULL,
	"centre_lng" double precision NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cuisines" (
	"name" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dish_allergens" (
	"dish_id" text NOT NULL,
	"allergen" text NOT NULL,
	CONSTRAINT "dish_allergens_dish_id_allergen_pk" PRIMARY KEY("dish_id","allergen")
);
--> statement-breakpoint
CREATE TABLE "dishes" (
	"id" text PRIMARY KEY NOT NULL,
	"restaurant_id" text NOT NULL,
	"name" text NOT NULL,
	"veg_type" "veg_type" NOT NULL,
	"jain_friendly" boolean NOT NULL,
	"spice_level" smallint NOT NULL,
	"allergens_declared" boolean DEFAULT false NOT NULL,
	"price" integer NOT NULL,
	"prep_minutes" smallint NOT NULL,
	"rating" numeric(2, 1) NOT NULL,
	CONSTRAINT "dishes_jain_is_veg" CHECK (not "dishes"."jain_friendly" or "dishes"."veg_type" = 'veg'),
	CONSTRAINT "dishes_spice_range" CHECK ("dishes"."spice_level" between 0 and 5),
	CONSTRAINT "dishes_price_positive" CHECK ("dishes"."price" > 0),
	CONSTRAINT "dishes_prep_positive" CHECK ("dishes"."prep_minutes" > 0),
	CONSTRAINT "dishes_rating_range" CHECK ("dishes"."rating" between 0 and 5)
);
--> statement-breakpoint
CREATE TABLE "restaurants" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"city" text NOT NULL,
	"cuisine" text NOT NULL,
	"untrusted_description" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"rating" numeric(2, 1) NOT NULL,
	"opens_at" time NOT NULL,
	"closes_at" time NOT NULL,
	"is_open" boolean NOT NULL,
	"price_band" smallint NOT NULL,
	CONSTRAINT "restaurants_rating_range" CHECK ("restaurants"."rating" between 0 and 5),
	CONSTRAINT "restaurants_price_band_range" CHECK ("restaurants"."price_band" between 1 and 4),
	CONSTRAINT "restaurants_position_range" CHECK ("restaurants"."lat" between -90 and 90 and "restaurants"."lng" between -180 and 180),
	CONSTRAINT "restaurants_hours_not_empty" CHECK ("restaurants"."opens_at" <> "restaurants"."closes_at")
);
--> statement-breakpoint
ALTER TABLE "dish_allergens" ADD CONSTRAINT "dish_allergens_dish_id_dishes_id_fk" FOREIGN KEY ("dish_id") REFERENCES "public"."dishes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dish_allergens" ADD CONSTRAINT "dish_allergens_allergen_allergens_code_fk" FOREIGN KEY ("allergen") REFERENCES "public"."allergens"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_city_cities_name_fk" FOREIGN KEY ("city") REFERENCES "public"."cities"("name") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_cuisine_cuisines_name_fk" FOREIGN KEY ("cuisine") REFERENCES "public"."cuisines"("name") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dishes_restaurant_idx" ON "dishes" USING btree ("restaurant_id");--> statement-breakpoint
CREATE INDEX "restaurants_city_idx" ON "restaurants" USING btree ("city");