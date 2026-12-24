import { getDb } from "@/server/db/client";
import { previewOrder } from "@/server/domain/ordering/orders";
import { respond } from "@/server/http/respond";
import { judgingNotices, requireDiner } from "@/server/http/session";

/** Previews the cart. Takes no body, so nothing in a request can change what is quoted. */
export function POST(request: Request) {
  return respond("POST /api/orders/preview", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    return { ...(await previewOrder(getDb(), diner, now)), notices: judgingNotices(diner) };
  });
}
