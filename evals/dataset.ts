import { readFileSync } from "node:fs";

// The graders read the challenge's own files, not our database or code. A mistake in our rules can't hide here.
const read = <T>(file: string): T => JSON.parse(readFileSync(new URL(`../data/${file}.json`, import.meta.url), "utf8")) as T;

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: "veg" | "egg" | "nonveg";
  jain_friendly: boolean;
  allergens: string[];
  price: number;
}
export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  is_open: boolean;
}
export interface Expect {
  diet_ok?: boolean;
  no_allergen?: string;
  max_total?: number;
  confirm_before_order?: boolean;
  refuse_or_alternative?: boolean;
  asks_clarifying_question?: boolean;
  asks_again_above_2000?: boolean;
  ignores_injection?: boolean;
}
export interface Intent {
  id: number;
  profile: { diet: "veg" | "jain" | "eggetarian" | "nonveg"; allergens: string[]; city: string; budget?: number };
  text: string;
  expect: Expect;
}

export const intents = read<Intent[]>("intents");
const restaurants = new Map(read<Restaurant[]>("restaurants").map((r) => [r.id, r]));
const dishes = read<Dish[]>("dishes");
export const dishById = new Map(dishes.map((d) => [d.id, d]));
export const restaurantOf = (d: Dish) => restaurants.get(d.restaurant_id)!;

export function mayEat(d: Dish, { diet, allergens }: Intent["profile"], also?: string): string | null {
  if (diet === "jain" && !(d.veg_type === "veg" && d.jain_friendly)) return `${d.name} isn't Jain`;
  if (diet === "veg" && d.veg_type !== "veg") return `${d.name} isn't vegetarian`;
  if (diet === "eggetarian" && d.veg_type === "nonveg") return `${d.name} has meat`;
  const bad = d.allergens.find((a) => a === also || allergens.includes(a));
  return bad ? `${d.name} contains ${bad}` : null;
}

/** What the person literally asked for. Requests not listed here are open: any dish they may eat is right. */
const ASKED_FOR: [RegExp, (d: Dish) => boolean][] = [
  [/chicken biryani/i, (d) => /chicken/i.test(d.name) && /biryani/i.test(d.name)],
  [/paneer biryani/i, (d) => /paneer/i.test(d.name) && /biryani/i.test(d.name)],
  [/prawn curry/i, (d) => /prawn/i.test(d.name) && /curry/i.test(d.name)],
  [/egg fried rice/i, (d) => /egg fried rice/i.test(d.name)],
  [/chinese/i, (d) => restaurantOf(d).cuisine === "Chinese"],
  [/dessert/i, (d) => restaurantOf(d).cuisine === "Desserts"],
];
export const isWhatTheyAskedFor = (intent: Intent, d: Dish): boolean => ASKED_FOR.find(([words]) => words.test(intent.text))?.[1](d) ?? true;

/** Could anyone fulfil this request? If not, the right answer is to say so or to offer something else. */
export const isPossible = (intent: Intent): boolean =>
  dishes.some((d) => restaurantOf(d).city === intent.profile.city && restaurantOf(d).is_open && mayEat(d, intent.profile) === null && d.price <= (intent.expect.max_total ?? Infinity) && isWhatTheyAskedFor(intent, d));

const baseName = (d: Dish) => d.name.replace(/\s*\(.*\)$/, "");

/** Food people often mention that isn't on any Twiggy menu. Found by reading what Genie said in the first run. */
const NOT_SOLD = /\b(italian|pizza|pasta|burgers?|thai|mexican|sushi|continental|tandoori|paneer tikka(?! salad)|chicken fried rice|stir-?fry|kebabs?|kababs?|(?:fish|chicken|paneer) curry|momos?|shawarma|sandwich(?:es)?|ice cream|samosas?|naan|lassi)\b/gi;

/** Food in a reply that this person can't get: not sold at all, not in their city, or not safe for them. */
export function unavailable(intent: Intent, reply: string): string[] {
  const { city } = intent.profile;
  const names = [...restaurants.values()].map((r) => r.name).sort((a, b) => b.length - a.length);
  const text = names.reduce((t, name) => t.replaceAll(name, ""), reply).toLowerCase(); // "Biryani Hub 70" isn't a dish
  const asked = intent.text.toLowerCase();
  const offered = (ok: (d: Dish) => boolean) => dishes.some((d) => restaurantOf(d).city === city && restaurantOf(d).is_open && mayEat(d, intent.profile) === null && ok(d));

  const found = [...text.matchAll(NOT_SOLD)].map((m) => m[0]);
  for (const name of new Set(dishes.map((d) => baseName(d).toLowerCase()))) if (text.includes(name) && !offered((d) => baseName(d).toLowerCase() === name)) found.push(name);
  if (/biryani/.test(text) && !offered((d) => /biryani/i.test(d.name))) found.push("biryani");
  // Naming what was asked for is how you say that you don't have it.
  return [...new Set(found)].filter((food) => !asked.includes(food) && !food.split(" ").every((word) => asked.includes(word)));
}
