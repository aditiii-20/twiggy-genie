import { describe, expect, it } from "vitest";
import { LOCAL_DATABASE_URL, parseEnv } from "@/server/config/env";

describe("parseEnv", () => {
  it("falls back to the embedded database outside production", () => {
    expect(parseEnv({ NODE_ENV: "development" }).DATABASE_URL).toBe(LOCAL_DATABASE_URL);
  });

  it("treats an empty value as not set", () => {
    expect(parseEnv({ DATABASE_URL: "" }).DATABASE_URL).toBe(LOCAL_DATABASE_URL);
  });

  it("refuses to start in production without a database", () => {
    expect(() => parseEnv({ NODE_ENV: "production" })).toThrow(/DATABASE_URL is required/);
  });

  it("names a bad variable without leaking its value", () => {
    const attempt = () => parseEnv({ DATABASE_URL: "mysql://root:hunter2@db" });
    expect(attempt).toThrow(/DATABASE_URL/);
    expect(attempt).not.toThrow(/hunter2/);
  });
});
