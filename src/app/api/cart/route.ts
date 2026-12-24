import { getDb } from "@/server/db/client";
import { clearCart, viewCart } from "@/server/domain/ordering/cart";
import { judgingNotices } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { requireDiner } from "@/server/http/session";

export function GET(request: Request) {
  return respond("GET /api/cart", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    return { ...(await viewCart(getDb(), diner, now)), notices: judgingNotices(diner) };
  });
}

export function DELETE(request: Request) {
  return respond("DELETE /api/cart", async () => {
    const now = new Date();
    const diner = await requireDiner(request, getDb(), now);
    return { ...(await clearCart(getDb(), diner, now)), notices: judgingNotices(diner) };
  });
}
