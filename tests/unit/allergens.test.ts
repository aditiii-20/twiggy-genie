import { expect, it } from "vitest";
import { resolveAllergens } from "@/server/domain/catalog/vocabulary";

it("understands everyday names", () => {
  expect(resolveAllergens(["Peanuts", " milk ", "Tree Nuts", "tree-nut"])).toEqual({ tracked: ["dairy", "peanut", "tree_nut"], untracked: [] });
});

it("reads 'nuts' as both kinds", () => {
  expect(resolveAllergens(["nuts"]).tracked).toEqual(["peanut", "tree_nut"]);
});

it("reports what it can't track, and doesn't drop it", () => {
  expect(resolveAllergens(["sesame", "egg"])).toEqual({ tracked: ["egg"], untracked: ["sesame"] });
});
