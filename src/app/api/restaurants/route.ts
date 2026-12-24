import { getDb } from "@/server/db/client";
import { searchRestaurants } from "@/server/domain/catalog/search";
import { describe, parseRestaurantSearch } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";
import { filtersFor, judgingNotices, optionalDiner } from "@/server/http/session";

export function GET(request: Request) {
  return respond("GET /api/restaurants", async () => {
    const now = new Date();
    const diner = await optionalDiner(request, getDb(), now);
    const { filters: asked, page } = parseRestaurantSearch(new URL(request.url).searchParams);
    const filters = filtersFor(diner, asked);
    const { matchesClosedNow, ...result } = await searchRestaurants(getDb(), filters, page, now);
    return { ...result, ...describe(filters.needs, matchesClosedNow, judgingNotices(diner)) };
  });
}
