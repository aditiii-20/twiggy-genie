import { getDb } from "@/server/db/client";
import { searchDishes } from "@/server/domain/catalog/search";
import { describeNeeds, parseDishSearch } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";

export function GET(request: Request) {
  return respond("GET /api/dishes", async () => {
    const { filters, page } = parseDishSearch(new URL(request.url).searchParams);
    return { ...(await searchDishes(getDb(), filters, page, new Date())), ...describeNeeds(filters.needs) };
  });
}
