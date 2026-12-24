import { getDb } from "@/server/db/client";
import { getMenu } from "@/server/domain/catalog/search";
import { parseNeeds } from "@/server/http/catalog-query";
import { openingHoursFor } from "@/server/domain/identity/access";
import { describe, judgingNotices, needsFor } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { limitCatalogue, optionalDiner } from "@/server/http/session";

export function GET(request: Request, { params }: RouteContext<"/api/restaurants/[id]/menu">) {
  return respond("GET /api/restaurants/[id]/menu", async () => {
    const now = new Date();
    const diner = await optionalDiner(request, getDb(), now);
    await limitCatalogue(request, getDb(), diner, now);
    const needs = needsFor(diner, parseNeeds(new URL(request.url).searchParams));
    return { ...(await getMenu(getDb(), (await params).id, needs, now, { openingHours: diner ? openingHoursFor(diner) : "enforced" })), ...describe(needs, 0, judgingNotices(diner)) };
  });
}
