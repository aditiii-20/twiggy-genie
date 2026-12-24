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

  it("refuses an embedded database on Vercel, but allows it for a local production run", () => {
    const env = { NODE_ENV: "production", DATABASE_URL: "pglite:./.data/pg" };
    expect(() => parseEnv({ ...env, VERCEL: "1" })).toThrow(/real Postgres/);
    expect(parseEnv(env).DATABASE_URL).toBe(env.DATABASE_URL);
  });

  it("requires TLS to a remote production database, without leaking the password", () => {
    const parse = (url: string) => () => parseEnv({ NODE_ENV: "production", DATABASE_URL: url });
    expect(parse("postgresql://u:hunter2@db.example.com/x")).toThrow(/sslmode=require/);
    expect(parse("postgresql://u:hunter2@db.example.com/x")).not.toThrow(/hunter2/);
    expect(parse("postgresql://u:p@db.example.com/x?sslmode=disable")).toThrow(/sslmode=require/);
    expect(parse("postgresql://u:p@db.example.com/x?sslmode=require")).not.toThrow();
    expect(parse("postgresql://u:p@localhost:5432/x")).not.toThrow();
  });

  it("rejects a judge key short enough to guess, without printing it, and allows none", () => {
    const attempt = () => parseEnv({ JUDGE_KEY: "letmein" });
    expect(attempt).toThrow(/JUDGE_KEY must be at least 32/);
    expect(attempt).not.toThrow(/letmein/);
    expect(parseEnv({ JUDGE_KEY: "" }).JUDGE_KEY).toBeUndefined();
  });

  it("opens the hours to test accounts only until an exact moment, at most 31 days away", () => {
    const parse = (value: string) => parseEnv({ EVAL_HOURS_WAIVED_UNTIL: value }).EVAL_HOURS_WAIVED_UNTIL;
    const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();
    expect(parse("")).toBeUndefined();
    expect(parse("2026-01-31T23:59:00+05:30")).toEqual(new Date("2026-01-31T18:29:00Z"));
    expect(parse(inDays(30))).toBeInstanceOf(Date);
    for (const bad of ["2026-12-31", "2026-12-31T23:59:00", "true", "forever", inDays(32), "2062-12-31T23:59:00Z"]) expect(() => parse(bad), bad).toThrow(/EVAL_HOURS_WAIVED_UNTIL/);
  });

  it("runs orders in real time unless told otherwise, and refuses a speed that leaves no time to cancel", () => {
    expect(parseEnv({}).ORDER_SIMULATION_SPEED).toBe(1);
    expect(parseEnv({ ORDER_SIMULATION_SPEED: "10" }).ORDER_SIMULATION_SPEED).toBe(10);
    for (const bad of ["0", "61", "fast"]) expect(() => parseEnv({ ORDER_SIMULATION_SPEED: bad })).toThrow(/ORDER_SIMULATION_SPEED/);
  });

  it("names a bad variable without leaking its value", () => {
    const attempt = () => parseEnv({ DATABASE_URL: "mysql://root:hunter2@db" });
    expect(attempt).toThrow(/DATABASE_URL/);
    expect(attempt).not.toThrow(/hunter2/);
  });
});
