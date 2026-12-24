import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkReadiness } from "@/server/health/readiness";

beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => void vi.restoreAllMocks());

it("is ready when the database answers and has a menu", async () => {
  expect((await checkReadiness(async () => 3000)).ready).toBe(true);
});

it("is not ready with an empty catalogue", async () => {
  expect(await checkReadiness(async () => 0)).toMatchObject({ ready: false, checks: { database: { ok: true }, catalog: { ok: false } } });
});

it("reports a failure without exposing its cause", async () => {
  const result = await checkReadiness(async () => {
    throw new Error("password authentication failed for user admin");
  });
  expect(result.ready).toBe(false);
  expect(JSON.stringify(result)).not.toContain("admin");
  expect(console.error).toHaveBeenCalledOnce();
});

it("gives up on a database that never answers", async () => {
  expect((await checkReadiness(() => new Promise(() => {}), 20)).ready).toBe(false);
});
