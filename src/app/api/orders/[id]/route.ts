import { getDb } from "@/server/db/client";
import { getOrder } from "@/server/domain/ordering/lifecycle";
import { respond } from "@/server/http/respond";
import { requireDiner, uuidOr } from "@/server/http/session";

export function GET(request: Request, { params }: RouteContext<"/api/orders/[id]">) {
  return respond("GET /api/orders/[id]", async () => {
    const now = new Date();
    const { userId } = await requireDiner(request, getDb(), now);
    return getOrder(getDb(), userId, uuidOr("ORDER_NOT_FOUND", (await params).id), now);
  });
}
