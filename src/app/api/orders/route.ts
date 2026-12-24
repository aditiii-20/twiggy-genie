import { z } from "zod";
import { getEnv } from "@/server/config/env";
import { getDb } from "@/server/db/client";
import { listOrders } from "@/server/domain/ordering/lifecycle";
import { placeOrder } from "@/server/domain/ordering/orders";
import { judgingNotices } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { readJson, requireDiner } from "@/server/http/session";

const body = z.strictObject({ confirmationId: z.uuid(), highValueConfirmed: z.boolean().default(false) });

/** The 20 most recent. */
export function GET(request: Request) {
  return respond("GET /api/orders", async () => {
    const now = new Date();
    const { userId } = await requireDiner(request, getDb(), now);
    return { orders: await listOrders(getDb(), userId, now, { limit: 20, offset: 0 }) };
  });
}

export function POST(request: Request) {
  return respond("POST /api/orders", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    const { confirmationId, highValueConfirmed } = await readJson(request, body);
    const order = await placeOrder(getDb(), diner, confirmationId, highValueConfirmed, now, getEnv().ORDER_SIMULATION_SPEED);
    return { ...order, notices: judgingNotices(diner) };
  });
}
