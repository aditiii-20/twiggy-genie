import { getDb } from "@/server/db/client";
import { searchDishes } from "@/server/domain/catalog/search";
import { describe, parseDishSearch } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";

export function GET(request: Request) {
  return respond("GET /api/dishes", async () => {
    const { filters, page } = parseDishSearch(new URL(request.url).searchParams);
    const { matchesClosedNow, ...result } = await searchDishes(getDb(), filters, page, new Date());
    return { ...result, ...describe(filters.needs, matchesClosedNow) };
  });
}
