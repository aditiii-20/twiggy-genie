import { z } from "zod";
import { getDb } from "@/server/db/client";
import { previewOrder } from "@/server/domain/ordering/orders";
import { respond } from "@/server/http/respond";
import { judgingNotices, readJson, requireDiner } from "@/server/http/session";

const body = z.strictObject({
  restaurantId: z.string().max(20),
  items: z.array(z.strictObject({ dishId: z.string().max(20), quantity: z.number().int().min(1).max(50) })).min(1).max(50),
});

export function POST(request: Request) {
  return respond("POST /api/orders/preview", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    const { restaurantId, items } = await readJson(request, body);
    return { ...(await previewOrder(getDb(), diner, restaurantId, items, now)), notices: judgingNotices(diner) };
  });
}
