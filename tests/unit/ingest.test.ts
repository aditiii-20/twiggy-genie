import { describe, expect, it } from "vitest";
import { validateDataset } from "@/server/ingest/validate";

const restaurant = {
  id: "R001", name: "Test Kitchen", city: "Pune", cuisine: "Chinese", description: "", lat: 18.5, lng: 73.8,
  rating: 4.1, open_hours: "10:00-23:00", is_open: true, price_band: 2,
};
const dish = {
  id: "D0001", restaurant_id: "R001", name: "Veg Momo", veg_type: "veg", jain_friendly: false, spice_level: 2,
  allergens: ["gluten"], price: 150, prep_minutes: 15, rating: 4.0,
};
const check = (restaurants: unknown, dishes: unknown) => validateDataset({ restaurants, dishes });
const errorsOf = (restaurants: unknown, dishes: unknown) => {
  const result = check(restaurants, dishes);
  return result.ok ? [] : result.errors.map((e) => `${e.file} ${e.row}: ${e.message}`);
};

describe("validateDataset", () => {
  it("accepts a good dataset without warnings", () => {
    expect(check([restaurant], [dish])).toMatchObject({ ok: true, warnings: [] });
  });

  it.each([
    ["missing", { ...dish, allergens: undefined }],
    ["null", { ...dish, allergens: null }],
  ])("keeps %s allergens as unknown, never as none", (_, row) => {
    const result = check([restaurant], [row]);
    expect(result).toMatchObject({ ok: true, dataset: { dishes: [{ allergens: null }] } });
    expect(result.warnings[0]?.message).toMatch(/allergens unknown/);
  });

  it("keeps an empty list as declared none", () => {
    expect(check([restaurant], [{ ...dish, allergens: [] }])).toMatchObject({ ok: true, dataset: { dishes: [{ allergens: [] }] } });
  });

  it("rejects an allergen it doesn't recognise, instead of dropping it", () => {
    expect(errorsOf([restaurant], [{ ...dish, allergens: ["gluten", "sesame"] }])[0]).toMatch(/D0001 \(row 1\): allergens\.1/);
  });

  it("finds duplicate ids and says where the first one was", () => {
    expect(errorsOf([restaurant, restaurant], [dish, dish])).toEqual([
      "restaurants R001 (row 2): duplicate id, first used in row 1",
      "dishes D0001 (row 2): duplicate id, first used in row 1",
    ]);
  });

  it("finds dishes that belong to no restaurant", () => {
    expect(errorsOf([restaurant], [{ ...dish, restaurant_id: "R999" }])).toEqual(["dishes D0001: restaurant_id: R999 does not exist"]);
  });

  it("doesn't call a dish an orphan when its restaurant is merely invalid", () => {
    expect(errorsOf([{ ...restaurant, rating: 9 }], [dish])).toHaveLength(1);
  });

  it("reports every problem at once", () => {
    const errors = errorsOf([{ ...restaurant, open_hours: "10-23" }], [{ ...dish, price: 0, prep_minutes: "15", name: " Momo" }]);
    expect(errors).toHaveLength(4);
  });

  it.each([
    ["a jain dish that isn't veg", { veg_type: "nonveg", jain_friendly: true }],
    ["an egg dish that doesn't list egg", { veg_type: "egg" }],
    ["a repeated allergen", { allergens: ["soy", "soy"] }],
    ["an unexpected column", { calories: 200 }],
    ["a missing name", { name: undefined }],
  ])("rejects %s", (_, change) => {
    expect(errorsOf([restaurant], [{ ...dish, ...change }])).toHaveLength(1);
  });

  it("rejects a city whose time zone isn't known, because its hours would be meaningless", () => {
    expect(errorsOf([{ ...restaurant, city: "Dubai" }], [dish])[0]).toMatch(/city: has no known time zone/);
  });

  it("rejects a column for closing days until we decide how to load it", () => {
    expect(errorsOf([{ ...restaurant, closed_on: "Monday" }], [dish])).toHaveLength(1);
  });

  it("rejects files that are empty or not lists", () => {
    expect(errorsOf([], {})).toEqual(["restaurants file: is empty", "dishes file: is not a list"]);
  });
});
