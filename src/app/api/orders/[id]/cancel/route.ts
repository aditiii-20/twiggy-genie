import { getDb } from "@/server/db/client";
import { cancelOrder } from "@/server/domain/ordering/lifecycle";
import { respond } from "@/server/http/respond";
import { requireDiner, uuidOr } from "@/server/http/session";

export function POST(request: Request, { params }: RouteContext<"/api/orders/[id]/cancel">) {
  return respond("POST /api/orders/[id]/cancel", async () => {
    const now = new Date();
    const { userId } = await requireDiner(request, getDb(), now);
    return cancelOrder(getDb(), userId, uuidOr("ORDER_NOT_FOUND", (await params).id), now);
  });
}
