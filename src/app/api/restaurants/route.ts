import { getDb } from "@/server/db/client";
import { searchRestaurants } from "@/server/domain/catalog/search";
import { parseRestaurantSearch } from "@/server/http/catalog-query";
import { describe, filtersFor, judgingNotices } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { limitCatalogue, optionalDiner } from "@/server/http/session";

export function GET(request: Request) {
  return respond("GET /api/restaurants", async () => {
    const now = new Date();
    const diner = await optionalDiner(request, getDb(), now);
    await limitCatalogue(request, getDb(), diner, now);
    const { filters: asked, page } = parseRestaurantSearch(new URL(request.url).searchParams);
    const filters = filtersFor(diner, asked);
    const { matchesClosedNow, ...result } = await searchRestaurants(getDb(), filters, page, now);
    return { ...result, ...describe(filters.needs, matchesClosedNow, judgingNotices(diner)) };
  });
}
