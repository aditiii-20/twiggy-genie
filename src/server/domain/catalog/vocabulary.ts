/** The only allergens the dataset tracks. Anything else is unknown, never "absent". */
export const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];

export const DIETS = ["jain", "veg", "eggetarian", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];

/** Plain-language names for tracked allergens. "nuts" is ambiguous, so it means both kinds. */
const ALIASES: Record<string, readonly Allergen[]> = {
  milk: ["dairy"],
  lactose: ["dairy"],
  eggs: ["egg"],
  wheat: ["gluten"],
  peanuts: ["peanut"],
  groundnut: ["peanut"],
  groundnuts: ["peanut"],
  prawn: ["shellfish"],
  prawns: ["shellfish"],
  shrimp: ["shellfish"],
  crab: ["shellfish"],
  soya: ["soy"],
  nut: ["peanut", "tree_nut"],
  nuts: ["peanut", "tree_nut"],
  tree_nuts: ["tree_nut"],
};

const TRACKED = new Map<string, readonly Allergen[]>([
  ...Object.entries(ALIASES),
  ...ALLERGENS.map((a) => [a, [a]] as const),
]);

export interface AllergenRequest {
  tracked: Allergen[];
  /** Allergens we hold no data on. No dish can be called safe for these. */
  untracked: string[];
}

export function resolveAllergens(input: readonly string[]): AllergenRequest {
  const tracked = new Set<Allergen>();
  const untracked = new Set<string>();
  for (const raw of input) {
    const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
    const matches = TRACKED.get(key);
    if (matches) matches.forEach((a) => tracked.add(a));
    else untracked.add(raw.trim());
  }
  return { tracked: [...tracked].sort(), untracked: [...untracked].sort() };
}
