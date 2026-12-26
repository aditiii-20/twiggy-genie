import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as events from "@/app/api/orders/[id]/events/route";
import type { DatabaseHandle } from "@/server/db/client";
import { dishAllergens, orders } from "@/server/db/schema";
import * as models from "@/server/agent/models";
import { authenticate, issueEvalToken, type Diner } from "@/server/domain/identity/access";
import { startDemo } from "@/server/domain/identity/accounts";
import { cancelOrder, DEMO_SPEED } from "@/server/domain/ordering/lifecycle";
import { usualDishes } from "@/server/domain/ordering/habits";
import { placeOrder } from "@/server/domain/ordering/orders";
import { Conversation } from "../../evals/conversation";
import { routeFetch } from "./client";
import { scripted } from "./fake-model";
import { india, loadedDatabase, LUNCH, needs, quote, rawDishes } from "./support";

const globals = globalThis as { __twiggyDb?: DatabaseHandle };
let db: DatabaseHandle["db"];
beforeAll(async () => {
  globals.__twiggyDb = await loadedDatabase();
  db = globals.__twiggyDb.db;
}, 60_000);
afterAll(async () => {
  vi.restoreAllMocks();
  await globals.__twiggyDb?.close();
});

const PROFILE = { diet: "nonveg" as const, allergens: [], city: "Bengaluru", budget: null };
/** Signed in at the real time, so that these tests need no fake clock. */
async function signIn(): Promise<{ diner: Diner; token: string }> {
  const { token } = await issueEvalToken(db, PROFILE, null, undefined, new Date());
  return { token, diner: await authenticate(db, token, "bearer", undefined, new Date()) };
}
const [a, b, c] = rawDishes.filter((d) => d.restaurant_id === "R001") as [(typeof rawDishes)[number], (typeof rawDishes)[number], (typeof rawDishes)[number]];
const order = async (diner: Diner, dishId: string, now = LUNCH) => (await placeOrder(db, diner, (await quote(db, diner, [{ dishId, quantity: 1 }], now)).confirmationId, false, now)).orderId;

describe("my usual", () => {
  it("is what this person ordered most, without cancelled orders or anyone else's", async () => {
    const [{ diner }, { diner: other }] = [await signIn(), await signIn()];
    expect(await usualDishes(db, diner, LUNCH)).toEqual([]);
    for (const id of [b.id, a.id, b.id]) await order(diner, id);
    await cancelOrder(db, diner.userId, await order(diner, c.id), LUNCH);
    await order(other, c.id);
    expect(await usualDishes(db, diner, LUNCH)).toMatchObject([{ dishId: b.id, timesOrdered: 2, canOrderNow: true }, { dishId: a.id, timesOrdered: 1 }]);
  });

  it("knows when an old favourite can't be ordered: closed, moved away, or no longer safe", async () => {
    const { diner } = await signIn();
    const risky = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length > 0)!;
    await order(diner, risky.id);
    const can = async (who: Diner, now = LUNCH) => (await usualDishes(db, who, now))[0]!.canOrderNow;
    expect(await can(diner)).toBe(true);
    expect(await can(diner, india("03:00"))).toBe(false);
    expect(await can({ ...diner, city: "Pune" })).toBe(false);
    expect(await can({ ...diner, needs: needs("nonveg", risky.allergens[0]!) })).toBe(false);

    const clean = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.length === 0)!;
    const careful = { ...diner, needs: needs("nonveg", "peanut") };
    await order(careful, clean.id, new Date(LUNCH.getTime() + 60_000));
    await db.insert(dishAllergens).values({ dishId: clean.id, allergen: "peanut" });
    expect((await usualDishes(db, careful, LUNCH)).find((d) => d.dishId === clean.id)!.canOrderNow).toBe(false);
    await db.delete(dishAllergens).where(eq(dishAllergens.dishId, clean.id));
  });

  it("is told to Genie, and still can't be ordered without a yes", async () => {
    const { token, diner } = await signIn();
    await order(diner, a.id);
    const fake = scripted([{ call: "place_order", args: {} }, { say: "Ordered your usual!" }]);
    vi.spyOn(models, "getGenieModel").mockReturnValue(fake.model);
    const chat = await Conversation.start("http://twiggy.test", PROFILE, routeFetch);
    Object.assign(chat, { token });
    const before = await db.$count(orders);
    await chat.say("my usual, same as always");
    expect(JSON.stringify(fake.seen[0]!.prompt[0])).toContain(a.id);
    expect(fake.tools(0)).not.toContain("place_order");
    expect(await db.$count(orders)).toBe(before);
  });
});

it("demo orders move six times faster, everyone else's in real time", async () => {
  const { token } = await startDemo(db, PROFILE, new Date());
  const demo = await authenticate(db, token, "cookie", undefined, new Date());
  const { diner } = await signIn();
  const minutes = async (who: Diner) => {
    const [row] = await db.select().from(orders).where(eq(orders.id, await order(who, a.id)));
    return [(row!.preparingAt.getTime() - row!.placedAt.getTime()) / 60_000, (row!.deliveredAt.getTime() - row!.placedAt.getTime()) / 60_000];
  };
  const [fast, normal] = [await minutes(demo), await minutes(diner)];
  expect(normal[0]).toBe(2);
  expect(fast.map((m) => Math.round(m * DEMO_SPEED * 100))).toEqual(normal.map((m) => Math.round(m * 100)));
});

describe("pushed tracking", () => {
  const open = (token: string, id: string, headers: Record<string, string> = {}, signal?: AbortSignal) =>
    events.GET(new Request(`http://test/api/orders/${id}/events`, { headers: { Authorization: `Bearer ${token}`, ...headers }, signal }), { params: Promise.resolve({ id }) });

  /** Gives an order a whole life of about a second, starting now. */
  async function quickOrder(diner: Diner) {
    const id = await order(diner, a.id);
    const at = (ms: number) => new Date(Date.now() + ms);
    const times = { placedAt: at(-1000), acceptedAt: at(250), preparingAt: at(500), outForDeliveryAt: at(750), deliveredAt: at(1000) };
    await db.update(orders).set(times).where(eq(orders.id, id));
    return { id, times };
  }
  async function read(response: Response) {
    const seen: { id: number; status: string; at: number }[] = [];
    const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      for (const [, id, data] of next.value.matchAll(/id: (\d)\nevent: status\ndata: (.*)\n/g)) seen.push({ id: Number(id), status: JSON.parse(data!).status, at: Date.now() });
    }
    return seen;
  }

  it("sends every status once, in order, just after it happens, and then ends", async () => {
    const { diner, token } = await signIn();
    const { id, times } = await quickOrder(diner);
    const response = await open(token, id);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const seen = await read(response);
    expect(seen.map((s) => s.status)).toEqual(["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    const late = [times.acceptedAt, times.preparingAt, times.outForDeliveryAt, times.deliveredAt].map((t, i) => seen[i + 1]!.at - t.getTime());
    for (const ms of late) expect(ms).toBeGreaterThanOrEqual(0);
    expect(Math.max(...late)).toBeLessThan(400);
  });

  it("after a reconnect, sends only what was missed, and says when it is over", async () => {
    const { diner, token } = await signIn();
    const { id } = await quickOrder(diner);
    expect((await read(await open(token, id, { "last-event-id": "2" }))).map((s) => s.status)).toEqual(["OUT_FOR_DELIVERY", "DELIVERED"]);
    expect((await open(token, id, { "last-event-id": "4" })).status).toBe(204);
  });

  it("is only for the person who ordered", async () => {
    const [{ diner }, { token: stranger }] = [await signIn(), await signIn()];
    const { id } = await quickOrder(diner);
    expect((await open(stranger, id)).status).toBe(404);
    expect((await open("twg_forged", id)).status).toBe(401);
    expect((await open(stranger, "nonsense")).status).toBe(404);
  });

  it("logs nothing as an error when all is well", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { diner, token } = await signIn();
    const { id } = await quickOrder(diner);
    await read(await open(token, id));
    expect((await open(token, id, { "last-event-id": "4" })).status).toBe(204);
    expect(logged.mock.calls).toEqual([]);
    logged.mockRestore();
  });

  it("stops when the person leaves", async () => {
    const { diner, token } = await signIn();
    const id = await order(diner, a.id);
    await db.update(orders).set({ placedAt: new Date(), acceptedAt: new Date(Date.now() + 60_000), preparingAt: new Date(Date.now() + 120_000), outForDeliveryAt: new Date(Date.now() + 180_000), deliveredAt: new Date(Date.now() + 240_000) }).where(eq(orders.id, id));
    const gone = new AbortController();
    setTimeout(() => gone.abort(), 100);
    const startedAt = Date.now();
    expect(await read(await open(token, id, {}, gone.signal))).toHaveLength(1);
    expect(Date.now() - startedAt).toBeLessThan(2000);
  });
});
