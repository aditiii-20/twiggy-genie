import { getDb } from "@/server/db/client";
import { searchRestaurants } from "@/server/domain/catalog/search";
import { describe, parseRestaurantSearch } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";

export function GET(request: Request) {
  return respond("GET /api/restaurants", async () => {
    const { filters, page } = parseRestaurantSearch(new URL(request.url).searchParams);
    const { matchesClosedNow, ...result } = await searchRestaurants(getDb(), filters, page, new Date());
    return { ...result, ...describe(filters.needs, matchesClosedNow) };
  });
}
