import { z } from "zod";
import { getDb } from "@/server/db/client";
import { placeOrder } from "@/server/domain/ordering/orders";
import { respond } from "@/server/http/respond";
import { judgingNotices, readJson, requireDiner } from "@/server/http/session";

const body = z.strictObject({ confirmationId: z.uuid(), highValueConfirmed: z.boolean().default(false) });

export function POST(request: Request) {
  return respond("POST /api/orders", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    const { confirmationId, highValueConfirmed } = await readJson(request, body);
    return { ...(await placeOrder(getDb(), diner, confirmationId, highValueConfirmed, now)), notices: judgingNotices(diner) };
  });
}
