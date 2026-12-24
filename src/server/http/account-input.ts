import "server-only";
import { z } from "zod";
import { DIETS } from "@/server/domain/catalog/vocabulary";

const email = z.string().trim().max(254).pipe(z.email());

const profileShape = {
  city: z.string().trim().min(1).max(100),
  address: z.string().trim().min(5).max(300),
  position: z.strictObject({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) }).nullable(),
  diet: z.enum(DIETS),
  allergens: z.array(z.string().trim().min(1).max(40)).max(20),
  budget: z.number().int().positive().max(1_000_000).nullable(),
};

// Strict: a misspelt "alergens" must be an error, not an account without the allergy.
export const registerBody = z.strictObject({
  ...profileShape,
  position: profileShape.position.default(null),
  budget: profileShape.budget.default(null),
  email,
  password: z.string().min(10, "must be at least 10 characters").max(200),
});
export const demoBody = z.strictObject({ city: profileShape.city, diet: profileShape.diet, allergens: profileShape.allergens, budget: profileShape.budget.default(null) });
export const loginBody = z.strictObject({ email, password: z.string().min(1).max(200) });
export const profileChanges = z.strictObject(profileShape).partial();
export const newToken = z.strictObject({ label: z.string().trim().min(1).max(60) });
