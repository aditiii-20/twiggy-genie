import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const tracked = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { encoding: "utf8" }).split("\0").filter(Boolean);

/** Our tokens, and the formats of the services this project uses or plans to. */
const SECRETS = /twg_[\w-]{43}|npg_\w{12,}|AIza[\w-]{35}|gsk_\w{40,}|sk-[\w-]{32,}|gh[pousr]_\w{36}|-----BEGIN [A-Z ]*PRIVATE KEY/;

it("no file that git would commit contains a secret", () => {
  expect(tracked.length).toBeGreaterThan(50);
  const read = (file: string) => { try { return readFileSync(file, "utf8"); } catch { return ""; } }; // deleted but not yet committed
  expect(tracked.filter((file) => SECRETS.test(read(file)))).toEqual([]);
});

it("the only .env file is the template, and it holds no key", () => {
  expect(tracked.filter((file) => /(^|\/)\.env/.test(file))).toEqual([".env.example"]);
  expect(readFileSync(".env.example", "utf8")).toMatch(/^JUDGE_KEY=$/m);
});
