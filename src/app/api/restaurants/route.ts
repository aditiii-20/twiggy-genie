import { getDb } from "@/server/db/client";
import { searchRestaurants } from "@/server/domain/catalog/search";
import { describeNeeds, parseRestaurantSearch } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";

export function GET(request: Request) {
  return respond("GET /api/restaurants", async () => {
    const { filters, page } = parseRestaurantSearch(new URL(request.url).searchParams);
    return { ...(await searchRestaurants(getDb(), filters, page, new Date())), ...describeNeeds(filters.needs) };
  });
}
