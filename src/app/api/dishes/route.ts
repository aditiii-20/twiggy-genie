import { getDb } from "@/server/db/client";
import { searchDishes } from "@/server/domain/catalog/search";
import { parseDishSearch } from "@/server/http/catalog-query";
import { describe, filtersFor, judgingNotices } from "@/server/domain/identity/applied";
import { respond } from "@/server/http/respond";
import { limitCatalogue, optionalDiner } from "@/server/http/session";

export function GET(request: Request) {
  return respond("GET /api/dishes", async () => {
    const now = new Date();
    const diner = await optionalDiner(request, getDb(), now);
    await limitCatalogue(request, getDb(), diner, now);
    const { filters: asked, page } = parseDishSearch(new URL(request.url).searchParams);
    const filters = filtersFor(diner, asked);
    const { matchesClosedNow, ...result } = await searchDishes(getDb(), filters, page, now);
    return { ...result, ...describe(filters.needs, matchesClosedNow, judgingNotices(diner)) };
  });
}
