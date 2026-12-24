import { getDb } from "@/server/db/client";
import { getOrder, type OrderStatus } from "@/server/domain/ordering/lifecycle";
import { respond } from "@/server/http/respond";
import { requireDiner, uuidOr } from "@/server/http/session";
import { log } from "@/server/observability/log";

export const maxDuration = 300;
/** Shorter than the platform's limit, so we end the stream and not the platform. The browser then reconnects by itself. */
const OPEN_FOR_MS = 240_000;
const KEEP_ALIVE_MS = 20_000;

const ORDER_OF: Record<OrderStatus, number> = { PLACED: 0, ACCEPTED: 1, PREPARING: 2, OUT_FOR_DELIVERY: 3, DELIVERED: 4, CANCELLED: 5 };

/**
 * Pushes each status change at the moment it happens (Server-Sent Events). The times are known when
 * the order is placed, so this waits for the next one and doesn't keep asking the database.
 */
export async function GET(request: Request, { params }: RouteContext<"/api/orders/[id]/events">) {
  let stream: Response | undefined;
  const refused = await respond("GET /api/orders/[id]/events", async () => {
    const db = getDb();
    const now = new Date();
    const { userId } = await requireDiner(request, db, now);
    const id = uuidOr("ORDER_NOT_FOUND", (await params).id);
    let order = await getOrder(db, userId, id, now);

    // After a reconnect the browser says what it saw last, so nothing is repeated or missed.
    let seen = Number(request.headers.get("last-event-id") ?? -1);
    if (order.nextChangeAt === null && ORDER_OF[order.status] <= seen) {
      stream = new Response(null, { status: 204 }); // tells the browser to stop reconnecting
      return;
    }

    const closeAt = Date.now() + OPEN_FOR_MS;
    const text = new TextEncoder();
    const wait = (ms: number) =>
      new Promise<void>((done) => {
        const timer = setTimeout(done, ms);
        request.signal.addEventListener("abort", () => (clearTimeout(timer), done()), { once: true });
      });

    const body = new ReadableStream<Uint8Array>({
      async start(out) {
        try {
          out.enqueue(text.encode("retry: 2000\n\n"));
          while (!request.signal.aborted) {
            const step = ORDER_OF[order.status];
            if (step > seen) {
              out.enqueue(text.encode(`id: ${step}\nevent: status\ndata: ${JSON.stringify(order)}\n\n`));
              seen = step;
            }
            if (order.nextChangeAt === null || Date.now() >= closeAt) break;
            const until = Math.min(order.nextChangeAt.getTime() - Date.now() + 25, closeAt - Date.now());
            await wait(Math.max(0, Math.min(until, KEEP_ALIVE_MS)));
            if (request.signal.aborted) break;
            if (Date.now() >= order.nextChangeAt.getTime()) order = await getOrder(db, userId, id, new Date());
            else out.enqueue(text.encode(": still here\n\n"));
          }
        } catch (error) {
          if (!request.signal.aborted) log("error", "tracking.failed", { error });
        } finally {
          try {
            out.close();
          } catch {} // the browser has already gone
        }
      },
    });
    stream = new Response(body, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Accel-Buffering": "no" } });
  });
  return stream ?? refused;
}
