-- Edited by hand: a required column can't be added to a table with rows unless they get a value.
-- Every city loaded before this migration is in India. The default is then removed, so a new city must state its own.
ALTER TABLE "cities" ADD COLUMN "timezone" text DEFAULT 'Asia/Kolkata' NOT NULL;--> statement-breakpoint
ALTER TABLE "cities" ALTER COLUMN "timezone" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "restaurants" ADD COLUMN "closed_days" smallint[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_closed_days_valid" CHECK ("restaurants"."closed_days" <@ array[1,2,3,4,5,6,7]::smallint[]);