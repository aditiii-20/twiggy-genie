import { getDb } from "@/server/db/client";
import { getMenu } from "@/server/domain/catalog/search";
import { describeNeeds, parseNeeds } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";

export function GET(request: Request, { params }: RouteContext<"/api/restaurants/[id]/menu">) {
  return respond("GET /api/restaurants/[id]/menu", async () => {
    const needs = parseNeeds(new URL(request.url).searchParams);
    return { ...(await getMenu(getDb(), (await params).id, needs, new Date())), ...describeNeeds(needs) };
  });
}
