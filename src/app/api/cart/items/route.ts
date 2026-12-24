import { z } from "zod";
import { getDb } from "@/server/db/client";
import { addToCart, MAX_QUANTITY } from "@/server/domain/ordering/cart";
import { judgingNotices } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { readJson, requireDiner } from "@/server/http/session";

const body = z.strictObject({
  dishId: z.string().min(1).max(20),
  quantity: z.number().int().min(1).max(MAX_QUANTITY).default(1),
  replaceCart: z.boolean().default(false),
});

export function POST(request: Request) {
  return respond("POST /api/cart/items", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    const { dishId, quantity, replaceCart } = await readJson(request, body);
    return { ...(await addToCart(getDb(), diner, dishId, quantity, replaceCart, now)), notices: judgingNotices(diner) };
  });
}
