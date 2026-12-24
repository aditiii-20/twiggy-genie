import { z } from "zod";
import { getDb } from "@/server/db/client";
import { MAX_QUANTITY, setQuantity } from "@/server/domain/ordering/cart";
import { judgingNotices } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { readJson, requireDiner } from "@/server/http/session";

const body = z.strictObject({ quantity: z.number().int().min(0).max(MAX_QUANTITY) });

/** Sets the quantity, so repeating the call changes nothing. Zero removes the dish. */
export function PUT(request: Request, { params }: RouteContext<"/api/cart/items/[dishId]">) {
  return respond("PUT /api/cart/items/[dishId]", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    const { quantity } = await readJson(request, body);
    return { ...(await setQuantity(getDb(), diner, (await params).dishId, quantity, now)), notices: judgingNotices(diner) };
  });
}
