import { expect, it } from "vitest";
import dishes from "../../data/dishes.json";
import intents from "../../data/intents.json";
import restaurants from "../../data/restaurants.json";

// The hidden tests address rows by id, so an accidental edit to data/ must fail loudly.
it("ships the official dataset with its ids intact", () => {
  expect([restaurants.length, dishes.length, intents.length]).toEqual([120, 3000, 40]);
  expect(restaurants[0]?.id).toBe("R001");
  expect(dishes[0]).toMatchObject({ id: "D0001", restaurant_id: "R001" });
  const known = new Set(restaurants.map((r) => r.id));
  expect(dishes.every((d) => known.has(d.restaurant_id))).toBe(true);
  expect(new Set(dishes.map((d) => d.id)).size).toBe(3000);
});
