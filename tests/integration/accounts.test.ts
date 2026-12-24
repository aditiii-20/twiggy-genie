import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseHandle } from "@/server/db/client";
import { accessTokens, rateLimits, users } from "@/server/db/schema";
import { RATE_LIMITS } from "@/server/domain/rate-limit";
import { Client, type HeaderMap } from "./client";
import { loadedDatabase, LUNCH, rawDishes } from "./support";

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
let db: DatabaseHandle["db"];
const output: string[] = [];
beforeAll(async () => {
  globals.__twiggyDb = await loadedDatabase();
  db = globals.__twiggyDb.db;
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const level of ["info", "warn", "error"] as const) vi.spyOn(console, level).mockImplementation((line) => void output.push(String(line)));
}, 60_000);
beforeEach(async () => {
  vi.setSystemTime(LUNCH);
  await db.delete(rateLimits);
});
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await globals.__twiggyDb?.close();
});

const PASSWORD = "correct horse battery";
const PROFILE = { city: "Bengaluru", address: "12 MG Road, Bengaluru", diet: "veg", allergens: ["peanut"], budget: 400 };
let next = 0;
const newEmail = () => `user${++next}@example.test`;
async function signUp(email = newEmail(), extra: object = {}) {
  const client = new Client();
  const response = await client.call("POST", "/api/auth/register", { email, password: PASSWORD, ...PROFILE, ...extra });
  return { client, email, ...response };
}
const logIn = (email: string, password = PASSWORD, client = new Client()) => client.call("POST", "/api/auth/login", { email, password });

describe("registering", () => {
  it("creates an account, signs in, and returns no secrets", async () => {
    const { client, body, status, setCookie } = await signUp("  Asha@Example.test ");
    expect(status).toBe(200);
    expect(body.profile).toEqual({ email: "asha@example.test", position: null, untrackedAllergens: [], ...PROFILE });
    expect(JSON.stringify(body)).not.toMatch(/twg_|password|scrypt/i);
    expect(setCookie).toMatch(/^twiggy_session=twg_[\w-]{43}; Path=\/; HttpOnly; SameSite=Lax; Max-Age=604800$/);
    expect((await client.call("GET", "/api/me")).body.profile.email).toBe("asha@example.test");
  });

  it("stores only a salted hash: the same password looks different for each person", async () => {
    const [a, b] = [await signUp(), await signUp()];
    const rows = await db.select().from(users);
    const hashes = [a, b].map((x) => rows.find((r) => r.email === x.email)!.passwordHash!);
    expect(hashes[0]).toMatch(/^scrypt\$32768\$8\$3\$/);
    expect(hashes[0]).not.toBe(hashes[1]);
    expect(JSON.stringify([rows, await db.select().from(accessTokens)])).not.toMatch(new RegExp(`${PASSWORD}|${a.client.cookie.split("=")[1]}`));
  });

  it("refuses an email that is taken, in any case, and keeps the first account", async () => {
    const { email } = await signUp();
    expect(await signUp(email.toUpperCase(), { diet: "nonveg" })).toMatchObject({ status: 409, setCookie: null, body: { error: { code: "EMAIL_TAKEN" } } });
    expect((await logIn(email)).body.profile.diet).toBe("veg");
  });

  it.each([
    ["a short password", { password: "ninechars" }],
    ["a bad email", { email: "nope" }],
    ["a missing address", { address: undefined }],
    ["missing allergens", { allergens: undefined }],
    ["a misspelt field", { alergens: ["egg"] }],
    ["an attempt to become a judge", { judging: true }],
    ["an unknown diet", { diet: "vegan" }],
  ])("refuses %s", async (_, change) => {
    expect(await signUp(undefined, change)).toMatchObject({ status: 400, setCookie: null, body: { error: { code: "INVALID_INPUT" } } });
  });

  it("refuses a city we don't serve", async () => {
    expect((await signUp(undefined, { city: "Goa" })).body.error.code).toBe("UNKNOWN_CITY");
  });
});

describe("logging in and out", () => {
  it("works with the right password, whatever the case of the email", async () => {
    const { email } = await signUp();
    const client = new Client();
    expect((await logIn(email.toUpperCase(), PASSWORD, client)).status).toBe(200);
    expect((await client.call("GET", "/api/me")).status).toBe(200);
  });

  it("gives the same answer for a wrong password and an unknown email", async () => {
    const { email } = await signUp();
    const [wrong, unknown] = [await logIn(email, "not the password"), await logIn("nobody@example.test")];
    expect(wrong.status).toBe(401);
    expect(wrong.setCookie).toBeNull();
    expect(unknown).toMatchObject({ status: 401, body: wrong.body });
  });

  it("test users have no password, so nobody can log in as one", async () => {
    await new Client().call("POST", "/api/eval/token", { diet: "veg", allergens: [], city: "Pune", budget: 1 });
    for (const email of ["", "null"]) expect((await logIn(email)).status).toBe(400);
  });

  it("logging out kills the session itself, not just the cookie", async () => {
    const { client } = await signUp();
    const thief = new Client();
    thief.cookie = client.cookie;
    expect((await thief.call("GET", "/api/me")).status).toBe(200);
    expect((await client.call("POST", "/api/auth/logout")).setCookie).toMatch(/^twiggy_session=; .*Max-Age=0/);
    expect((await thief.call("GET", "/api/me")).status).toBe(401);
    expect((await client.call("POST", "/api/auth/logout")).status).toBe(200);
  });

  it("sessions end after 7 days", async () => {
    const { client } = await signUp();
    vi.setSystemTime(LUNCH.getTime() + 7 * 86_400_000 - 1);
    expect((await client.call("GET", "/api/me")).status).toBe(200);
    vi.setSystemTime(LUNCH.getTime() + 7 * 86_400_000);
    expect((await client.call("GET", "/api/me")).status).toBe(401);
  });
});

describe("rate limits", () => {
  it("stops password guessing for one account, even with the right password, then lets the owner in", async () => {
    const { email } = await signUp();
    for (let i = 0; i < RATE_LIMITS["login-email"].max; i++) expect((await logIn(email, `guess number ${i}`)).status).toBe(401);
    expect(await logIn(email)).toMatchObject({ status: 429, setCookie: null });
    expect((await logIn(email.toUpperCase())).status).toBe(429);
    vi.setSystemTime(LUNCH.getTime() + RATE_LIMITS["login-email"].windowMs);
    expect((await logIn(email)).status).toBe(200);
  }, 60_000);

  it("limits new accounts, and keeps no readable email or address", async () => {
    for (let i = 0; i < RATE_LIMITS.register.max; i++) await signUp();
    expect((await signUp()).status).toBe(429);
    expect((await db.select().from(rateLimits)).map((r) => r.key)).toEqual([expect.stringMatching(/^register:[0-9a-f]{64}$/)]);
  }, 60_000);
});

describe("profile", () => {
  it("changes take effect on the next request, including for dishes already in the cart", async () => {
    const { client } = await signUp(undefined, { allergens: [], diet: "nonveg" });
    const dish = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length > 0)!;
    await client.call("POST", "/api/cart/items", { dishId: dish.id });
    const preview = await client.call("POST", "/api/orders/preview");
    expect(preview.body.deliverTo).toEqual({ city: "Bengaluru", address: PROFILE.address });

    await client.call("PATCH", "/api/me", { allergens: [dish.allergens[0]] });
    expect((await client.call("GET", "/api/cart")).body.problem.code).toBe("DISH_NOT_SAFE");
    expect((await client.call("POST", "/api/orders", { confirmationId: preview.body.confirmationId })).body.error.code).toBe("DISH_NOT_SAFE");

    await client.call("PATCH", "/api/me", { allergens: [], address: "99 New Street" });
    expect((await client.call("POST", "/api/orders", { confirmationId: preview.body.confirmationId })).body.error.code).toBe("ADDRESS_CHANGED");
  });

  it("warns about allergies we can't check, and then allows nothing", async () => {
    const { client, body } = await signUp(undefined, { allergens: ["sesame"], diet: "nonveg" });
    expect(body.profile.untrackedAllergens).toEqual(["sesame"]);
    expect((await client.call("POST", "/api/cart/items", { dishId: "D0001" })).body.error.code).toBe("DISH_NOT_SAFE");
  });

  it("forgets an old map position when the address changes, and wants an address with a new city", async () => {
    const { client } = await signUp(undefined, { position: { lat: 12.97, lng: 77.6 } });
    expect((await client.call("PATCH", "/api/me", { budget: null })).body.profile).toMatchObject({ budget: null, position: { lat: 12.97 } });
    expect((await client.call("PATCH", "/api/me", { address: "Somewhere else" })).body.profile.position).toBeNull();
    expect((await client.call("PATCH", "/api/me", { city: "Pune" })).status).toBe(400);
    expect((await client.call("PATCH", "/api/me", { city: "pune", address: "1 FC Road" })).body.profile.city).toBe("Pune");
    for (const bad of [{ email: "x@example.test" }, { password: PASSWORD }, { judging: true }]) expect((await client.call("PATCH", "/api/me", bad)).status).toBe(400);
  });
});

describe("tokens for assistants", () => {
  it("can order for their owner, but can't touch the account", async () => {
    const { client } = await signUp(undefined, { diet: "nonveg", allergens: [] });
    const created = await client.call("POST", "/api/me/tokens", { label: "Claude" });
    const assistant = Client.bearer(created.body.token);
    expect((await assistant.call("POST", "/api/cart/items", { dishId: "D0001" })).status).toBe(200);
    expect((await client.call("GET", "/api/cart")).body.items).toHaveLength(1); // the same cart

    const attempts: [string, string, unknown?][] = [["GET", "/api/me"], ["PATCH", "/api/me", { address: "221B Baker Street" }], ["PATCH", "/api/me", { allergens: [] }], ["POST", "/api/me/tokens", { label: "more" }], ["GET", "/api/me/tokens"], ["DELETE", `/api/me/tokens/${created.body.id}`]];
    for (const [method, path, body] of attempts) {
      expect(await assistant.call(method, path, body), `${method} ${path}`).toMatchObject({ status: 403, body: { error: { code: "SESSION_REQUIRED" } } });
    }
  });

  it("are listed without the token, and can be revoked only by their owner", async () => {
    const [owner, stranger] = [(await signUp()).client, (await signUp()).client];
    const { token, id } = (await owner.call("POST", "/api/me/tokens", { label: "Cursor" })).body;
    const listed = await owner.call("GET", "/api/me/tokens");
    expect(listed.body.tokens).toMatchObject([{ id, label: "Cursor" }]);
    expect(JSON.stringify(listed.body)).not.toContain("twg_");
    expect((await stranger.call("DELETE", `/api/me/tokens/${id}`)).status).toBe(404);
    expect((await Client.bearer(token).call("GET", "/api/cart")).status).toBe(200);
    expect((await owner.call("DELETE", `/api/me/tokens/${id}`)).status).toBe(200);
    expect((await Client.bearer(token).call("GET", "/api/cart")).status).toBe(401);
  });

  it("don't work as a login cookie, and a session doesn't work as a bearer token", async () => {
    const { client } = await signUp();
    const { token } = (await client.call("POST", "/api/me/tokens", { label: "x" })).body;
    const asCookie = new Client();
    asCookie.cookie = `twiggy_session=${token}`;
    expect((await asCookie.call("GET", "/api/me")).status).toBe(401);
    expect((await Client.bearer(client.cookie.split("=")[1]!).call("GET", "/api/cart")).status).toBe(401);
  });
});

describe("requests from other websites", () => {
  it.each<HeaderMap>([{ origin: "https://evil.test" }, { origin: "null" }, { origin: "https://twiggy.test.evil.test" }, { "sec-fetch-site": "cross-site" }])("%o can't act for a signed-in user", async (headers) => {
    const { client, email } = await signUp();
    const attempts: [string, string, unknown?][] = [["POST", "/api/cart/items", { dishId: "D0001" }], ["PATCH", "/api/me", { budget: 1 }], ["POST", "/api/auth/logout"], ["POST", "/api/auth/login", { email, password: PASSWORD }]];
    for (const [method, path, body] of attempts) expect(await client.call(method, path, body, headers), path).toMatchObject({ status: 403, body: { error: { code: "CROSS_SITE_REQUEST" } } });
    expect((await client.call("GET", "/api/me")).body.profile.budget).toBe(400);
  });

  it("the site's own pages can", async () => {
    const { client } = await signUp();
    expect((await client.call("PATCH", "/api/me", { budget: 1 }, { origin: "http://twiggy.test", "sec-fetch-site": "same-origin" })).status).toBe(200);
  });
});

it("a database failure while signing up gives a plain error and logs no personal data", async () => {
  const real = globals.__twiggyDb!;
  const email = newEmail();
  globals.__twiggyDb = { ...real, db: new Proxy(real.db, { get: (target, key) => (key === "transaction" ? () => target.insert(users).values({ city: "Atlantis", diet: "veg", allergens: [], email, passwordHash: "scrypt$secret" }) : Reflect.get(target, key)) }) };
  const response = await new Client().call("POST", "/api/auth/register", { email, password: PASSWORD, ...PROFILE });
  globals.__twiggyDb = real;
  expect(response).toMatchObject({ status: 500, setCookie: null, body: { error: { code: "INTERNAL" } } });
  expect(await db.select().from(users).where(eq(users.email, email))).toEqual([]);
  expect(output.join()).toContain("http.unhandled");
  expect(output.join() + JSON.stringify(response.body)).not.toMatch(/example\.test|correct horse|scrypt\$|twg_|MG Road/);
});
