import { getDb } from "@/server/db/client";
import { resolveCity, whatIsOnOffer } from "@/server/domain/catalog/search";
import { parseOnOffer } from "@/server/http/catalog-query";
import { respond } from "@/server/http/respond";
import { limitCatalogue } from "@/server/http/session";

/** What a visitor with this city, diet and allergies could order now. Genie reads the same list, so the front page can't offer what Genie would refuse. */
export function GET(request: Request) {
  return respond("GET /api/on-offer", async () => {
    const now = new Date();
    await limitCatalogue(request, getDb(), null, now);
    const { city, needs } = parseOnOffer(new URL(request.url).searchParams);
    const { name } = await resolveCity(getDb(), city);
    const { byCuisine } = await whatIsOnOffer(getDb(), name, needs, now);
    return { city: name, dishes: [...new Set(Object.values(byCuisine).flat())] };
  });
}
