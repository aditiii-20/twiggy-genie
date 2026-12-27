import type { ReactNode } from "react";
import type { Profile } from "./api";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const DIETS = [["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Vegetarian, plus eggs"], ["nonveg", "I eat everything"]] as const;
const ALLERGENS = [["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"], ["egg", "Egg"], ["soy", "Soy"], ["shellfish", "Shellfish"]] as const;
/** What an untouched form says. */
export const FIRST_CHOICE = { city: CITIES[0]!, diet: DIETS[0][0] };
export const KNOWN_ALLERGENS: string[] = ALLERGENS.map(([value]) => value);

export const field = "mt-1 block w-full rounded-xl border border-ink/25 bg-white px-3 py-2.5 hover:border-ink";
export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block font-medium">{label}{hint && <span className="font-normal text-muted"> {hint}</span>}{children}</label>
);

/** City, diet, allergies and budget: the same for a demo, a new account and an existing profile. */
export function FoodFields({ profile }: { profile?: Profile }) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City"><select name="city" defaultValue={profile?.city} className={field}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Diet"><select name="diet" defaultValue={profile?.diet} className={field}>{DIETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      </div>
      <fieldset>
        <legend className="font-medium">Allergies</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALLERGENS.map(([value, label]) => (
            <label key={value} className="cursor-pointer rounded-full border border-ink/25 bg-white px-3 py-1.5 has-checked:border-chili has-checked:bg-chili has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-ink">
              <input type="checkbox" name="allergens" value={value} defaultChecked={profile?.allergens.includes(value)} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Usual budget" hint="(₹, optional)"><input name="budget" type="number" min={1} max={1000000} step={1} inputMode="numeric" placeholder="500" defaultValue={profile?.budget ?? undefined} className={field} /></Field>
    </>
  );
}
