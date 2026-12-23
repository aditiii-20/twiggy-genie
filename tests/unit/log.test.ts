import { afterEach, expect, it, vi } from "vitest";
import { log } from "@/server/observability/log";

afterEach(() => void vi.restoreAllMocks());

it("logs the root cause of a query error, never its parameters", () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const cause = Object.assign(new Error("connect refused"), { code: "ECONNREFUSED" });
  log("error", "test.event", { error: new Error("Failed query: select 1\nparams: asha@example.com", { cause }) });

  const line = String(spy.mock.calls[0]?.[0]);
  expect(JSON.parse(line)).toMatchObject({ level: "error", event: "test.event", error: "ECONNREFUSED: connect refused" });
  expect(line).not.toContain("asha@example.com");
});
