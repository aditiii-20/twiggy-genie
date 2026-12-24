import { getDb } from "@/server/db/client";
import { getMenu } from "@/server/domain/catalog/search";
import { describe, parseNeeds } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";
import { judgingNotices, needsFor, optionalDiner } from "@/server/http/session";

export function GET(request: Request, { params }: RouteContext<"/api/restaurants/[id]/menu">) {
  return respond("GET /api/restaurants/[id]/menu", async () => {
    const now = new Date();
    const diner = await optionalDiner(request, getDb(), now);
    const needs = needsFor(diner, parseNeeds(new URL(request.url).searchParams));
    return { ...(await getMenu(getDb(), (await params).id, needs, now)), ...describe(needs, 0, judgingNotices(diner)) };
  });
}
