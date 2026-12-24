import { randomBytes } from "node:crypto";
import { count, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as dishesRoute } from "@/app/api/dishes/route";
import { POST as tokenRoute } from "@/app/api/eval/token/route";
import { POST as previewRoute } from "@/app/api/orders/preview/route";
import { POST as placeRoute } from "@/app/api/orders/route";
import { GET as menuRoute } from "@/app/api/restaurants/[id]/menu/route";
import { GET as restaurantsRoute } from "@/app/api/restaurants/route";
import type { DatabaseHandle } from "@/server/db/client";
import { accessTokens, orderItems, orders, restaurants } from "@/server/db/schema";
import { authenticate, issueToken } from "@/server/domain/identity/access";
import { previewOrder } from "@/server/domain/ordering/orders";
import { india, loadedDatabase, rawRestaurants } from "./support";

/** Everything is closed. */
const NIGHT = india("03:00");
const LUNCHTIME = india("13:00");
const KEY = randomBytes(32).toString("base64url");
const PROFILE = { diet: "nonveg" as const, allergens: [] as string[], city: "Bengaluru", budget: 500 };
const CHEAP = { restaurantId: "R001", items: [{ dishId: "D0001", quantity: 1 }] };

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
let db: DatabaseHandle["db"];
beforeAll(async () => {
  process.env.JUDGE_KEY = KEY;
  globals.__twiggyDb = await loadedDatabase();
  db = globals.__twiggyDb.db;
  vi.useFakeTimers({ toFake: ["Date"] });
  for (const level of ["info", "warn"] as const) vi.spyOn(console, level).mockImplementation(() => {});
}, 60_000);
beforeEach(() => void vi.setSystemTime(NIGHT));
afterAll(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.JUDGE_KEY;
  await globals.__twiggyDb?.close();
});

type Headers_ = Record<string, string>;
async function send(route: (request: Request) => Promise<Response>, path: string, body?: unknown, headers: Headers_ = {}) {
  const response = await route(new Request(`http://test${path}`, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) }));
  return { status: response.status, body: await response.json() };
}
const bearer = (token: string): Headers_ => ({ Authorization: `Bearer ${token}` });
const getToken = (headers: Headers_ = {}, body: object = PROFILE, query = "") => send(tokenRoute, `/api/eval/token${query}`, body, headers);
const preview = (token: string, body: unknown = CHEAP, extra: Headers_ = {}) => send(previewRoute, "/api/orders/preview", body, { ...bearer(token), ...extra });
const place = (token: string, body: unknown, extra: Headers_ = {}) => send(placeRoute, "/api/orders", body, { ...bearer(token), ...extra });
const customer = async () => (await getToken()).body.token as string;
const judge = async () => (await getToken({ "X-Judge-Key": KEY })).body.token as string;
const orderCount = async () => (await db.select({ n: count() }).from(orders))[0]!.n;
const refused = { status: 409, body: { error: { code: "RESTAURANT_CLOSED" } } };

describe("customers", () => {
  it("can't order from any of the 120 restaurants while they are closed", async () => {
    for (const city of new Set(rawRestaurants.map((r) => r.city))) {
      const { token } = await issueToken(db, { ...PROFILE, city }, null, KEY, NIGHT);
      const diner = await authenticate(db, token, KEY, NIGHT);
      for (const r of rawRestaurants.filter((x) => x.city === city)) {
        await expect(previewOrder(db, diner, r.id, [], NIGHT), r.id).rejects.toMatchObject({ code: "RESTAURANT_CLOSED" });
      }
    }
  });

  it("can order while the restaurant is open", async () => {
    vi.setSystemTime(LUNCHTIME);
    const token = await customer();
    const quote = await preview(token);
    expect(quote).toMatchObject({ status: 200, body: { isTest: false, waivedClosure: null, notices: [] } });
    const placed = await place(token, { confirmationId: quote.body.confirmationId });
    expect(placed).toMatchObject({ status: 200, body: { status: "PLACED", isTest: false } });
  });

  it("can't use a confirmation from opening time after the restaurant has closed", async () => {
    vi.setSystemTime(india("22:55"));
    const token = await customer();
    const { body } = await preview(token);
    const before = await orderCount();
    vi.setSystemTime(india("23:00"));
    expect(await place(token, { confirmationId: body.confirmationId })).toMatchObject(refused);
    expect(await orderCount()).toBe(before);
  });
});

describe("authorised judges", () => {
  it("can search, read a menu, preview and place an order at 3 am, and it is recorded as a test", async () => {
    const issued = await getToken({ "X-Judge-Key": KEY });
    expect(issued.body.mode).toBe("judging");
    const auth = bearer(issued.body.token);

    const found = await send(restaurantsRoute, "/api/restaurants?city=Bengaluru&limit=50", undefined, auth);
    expect(found.body.items).toHaveLength(rawRestaurants.filter((r) => r.city === "Bengaluru" && r.is_open).length);
    const dishes = await send(dishesRoute, "/api/dishes?city=Bengaluru&limit=1", undefined, auth);
    const { id: dishId, restaurant } = dishes.body.items[0];

    const response = await menuRoute(new Request("http://test/menu", { headers: auth }), { params: Promise.resolve({ id: restaurant.id }) });
    const menu = await response.json();
    // Real status is still reported, and the mode announces itself.
    expect(menu.restaurant).toMatchObject({ takingOrders: false, closedReason: "OUTSIDE_HOURS" });
    for (const body of [found.body, dishes.body, menu]) expect(body.notices).toMatchObject([{ code: "JUDGING_MODE" }]);

    const quote = await preview(issued.body.token, { restaurantId: restaurant.id, items: [{ dishId, quantity: 2 }] });
    const placed = await place(issued.body.token, { confirmationId: quote.body.confirmationId });
    expect(placed).toMatchObject({ status: 200, body: { status: "PLACED", isTest: true, waivedClosure: "OUTSIDE_HOURS", notices: [{ code: "JUDGING_MODE" }] } });
    const [row] = await db.select().from(orders).where(eq(orders.id, placed.body.orderId));
    expect(row).toMatchObject({ isTest: true, waivedClosure: "OUTSIDE_HOURS", total: quote.body.total });
    expect(await db.select().from(orderItems).where(eq(orderItems.orderId, placed.body.orderId))).toMatchObject([{ dishId, quantity: 2 }]);
  });

  it("can order from the 111 active restaurants, never from the 9 marked is_open: false", async () => {
    let ordered = 0;
    for (const city of new Set(rawRestaurants.map((r) => r.city))) {
      const { token } = await issueToken(db, { ...PROFILE, city }, KEY, KEY, NIGHT);
      const diner = await authenticate(db, token, KEY, NIGHT);
      for (const r of rawRestaurants.filter((x) => x.city === city)) {
        const dishId = `D${String((Number(r.id.slice(1)) - 1) * 25 + 1).padStart(4, "0")}`;
        const attempt = previewOrder(db, diner, r.id, [{ dishId, quantity: 1 }], NIGHT);
        if (r.is_open) ordered += (await attempt).total > 0 ? 1 : 0;
        else await expect(attempt, r.id).rejects.toMatchObject({ code: "RESTAURANT_CLOSED", details: { reason: "NOT_ACCEPTING_ORDERS" } });
      }
    }
    expect(ordered).toBe(111);
  });

  it("change nothing for anyone else: hours, restaurants and public results stay the same", async () => {
    const snapshot = async () => ({
      rows: await db.select().from(restaurants).orderBy(restaurants.id),
      search: (await send(restaurantsRoute, "/api/restaurants?city=Bengaluru")).body,
    });
    const before = await snapshot();
    const token = await judge();
    const { body } = await preview(token);
    expect((await place(token, { confirmationId: body.confirmationId })).status).toBe(200);
    expect(await snapshot()).toEqual(before);
    expect(before.search).toMatchObject({ total: 0, notices: [{ code: "RESTAURANTS_CLOSED" }] });
    expect(await preview(await customer())).toMatchObject(refused);
  });
});

describe("getting judging access without the key", () => {
  it.each([
    ["a wrong key", randomBytes(32).toString("base64url")],
    ["an empty key", ""],
    ["part of the key", KEY.slice(0, -1)],
    ["the key plus more", `${KEY}x`],
    ["the key in another case", KEY.toLowerCase() === KEY ? KEY.toUpperCase() : KEY.toLowerCase()],
  ])("%s is refused, and gives no token at all", async (_, key) => {
    const { status, body } = await getToken({ "X-Judge-Key": key });
    expect([status, Object.keys(body), body.error.code]).toEqual([401, ["error"], "JUDGE_KEY_REJECTED"]);
  });

  it.each<[string, () => ReturnType<typeof getToken>]>([
    ["no key", () => getToken()],
    ["asking in the body", () => getToken({}, { ...PROFILE, judging: true, mode: "judging", isTest: true, openingHours: "waived" })],
    ["the real key in the body", () => getToken({}, { ...PROFILE, judgeKey: KEY, "x-judge-key": KEY })],
    ["the real key in the URL", () => getToken({}, PROFILE, `?x-judge-key=${KEY}&judge_key=${KEY}`)],
    ["the real key as a bearer token", () => getToken({ Authorization: `Bearer ${KEY}` })],
  ])("%s gives only an ordinary customer", async (_, request) => {
    const { status, body } = await request();
    expect([status, Object.keys(body)]).toEqual([200, ["token"]]);
    expect(await preview(body.token)).toMatchObject(refused);
  });

  it("a customer can't upgrade a request, even with the real key", async () => {
    const token = await customer();
    expect(await preview(token, CHEAP, { "X-Judge-Key": KEY })).toMatchObject(refused);
    for (const extra of [{ judging: true }, { isTest: true }, { openingHours: "waived" }]) {
      expect(await preview(token, { ...CHEAP, ...extra })).toMatchObject({ status: 400 });
    }
    const search = await send(dishesRoute, "/api/dishes?city=Bengaluru", undefined, { ...bearer(token), "X-Judge-Key": KEY });
    expect(search.body.total).toBe(0);
  });

  it("missing, forged and malformed tokens can't order", async () => {
    const bad: Headers_[] = [{}, bearer("twg_forged"), bearer(KEY), { Authorization: "Basic abc" }, { Authorization: "Bearer " }, { "X-Judge-Key": KEY }];
    for (const headers of bad) {
      for (const [route, body] of [[previewRoute, CHEAP], [placeRoute, { confirmationId: crypto.randomUUID() }]] as const) {
        expect(await send(route, "/api/orders", body, headers), JSON.stringify(headers)).toMatchObject({ status: 401 });
      }
    }
    // A bad token must not fall back to an anonymous search, which would ignore the person's allergies.
    expect((await send(dishesRoute, "/api/dishes?city=Bengaluru", undefined, bearer("twg_forged"))).status).toBe(401);
  });

  it("the key works on no deployment that hasn't set one", async () => {
    for (const offered of [KEY, "", "undefined"]) {
      await expect(issueToken(db, PROFILE, offered, undefined, NIGHT)).rejects.toMatchObject({ code: "JUDGE_KEY_REJECTED" });
    }
  });

  it("changing or removing the key ends judging tokens already issued, and leaves customers alone", async () => {
    const [forJudge, forCustomer] = [await judge(), await customer()];
    expect((await authenticate(db, forJudge, KEY, NIGHT)).judging).toBe(true);
    for (const key of [undefined, randomBytes(32).toString("base64url")]) {
      await expect(authenticate(db, forJudge, key, NIGHT)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
      expect((await authenticate(db, forCustomer, key, NIGHT)).judging).toBe(false);
    }
  });

  it("tokens stop working after 24 hours", async () => {
    const token = await judge();
    expect((await preview(token)).status).toBe(200);
    vi.setSystemTime(NIGHT.getTime() + 24 * 3600_000);
    expect((await preview(token)).status).toBe(401);
  });

  it("a judge's confirmation is useless to a customer", async () => {
    const { body } = await preview(await judge());
    expect(await place(await customer(), { confirmationId: body.confirmationId })).toMatchObject({ status: 404, body: { error: { code: "CONFIRMATION_NOT_FOUND" } } });
  });

  it("the database itself refuses a customer's order for a closed restaurant", async () => {
    const { body } = await preview(await judge());
    const { userId } = await authenticate(db, await customer(), KEY, NIGHT);
    const row = { userId, restaurantId: "R001", confirmationId: body.confirmationId, total: 1, etaMinutes: 1, placedAt: NIGHT };
    await expect(db.insert(orders).values({ ...row, isTest: false, waivedClosure: "OUTSIDE_HOURS" })).rejects.toThrow();
    await expect(db.insert(orders).values({ ...row, isTest: true, waivedClosure: "NOT_ACCEPTING_ORDERS" })).rejects.toThrow();
  });

  it("neither the key nor any token is stored or logged", async () => {
    const token = await judge();
    await getToken({ "X-Judge-Key": `${KEY}x` });
    const stored = JSON.stringify(await db.select().from(accessTokens));
    const logged = JSON.stringify([...vi.mocked(console.info).mock.calls, ...vi.mocked(console.warn).mock.calls]);
    expect(logged).toMatch(/judging\.token_issued.*judging\.key_rejected/);
    for (const text of [stored, logged]) expect(text).not.toMatch(new RegExp(`${KEY}|${token}`));
  });
});
