import { headers } from "next/headers";
import { getDb } from "@/server/db/client";
import { whatIsOnOffer } from "@/server/domain/catalog/search";
import { openingHoursFor } from "@/server/domain/identity/access";
import { getProfile } from "@/server/domain/identity/accounts";
import { DomainError } from "@/server/domain/errors";
import { optionalDiner } from "@/server/http/session";
import { Genie } from "./genie/Genie";
import { Welcome } from "./genie/Welcome";

export const dynamic = "force-dynamic";

/** One dish from each cuisine, then a second from each, so that the row isn't all dosa. */
function pick(cuisines: string[][], most = 12): string[] {
  const longest = Math.max(0, ...cuisines.map((c) => c.length));
  return Array.from({ length: longest }, (_, i) => cuisines.flatMap((c) => c[i] ?? [])).flat().slice(0, most);
}

async function currentPerson() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) return null;
  try {
    const now = new Date();
    const diner = await optionalDiner(new Request("http://internal/", { headers: { cookie } }), getDb(), now);
    if (!diner) return null;
    const [profile, offer] = await Promise.all([getProfile(getDb(), diner.userId), whatIsOnOffer(getDb(), diner.city, diner.needs, now, openingHoursFor(diner))]);
    return { id: diner.userId, profile, cravings: pick(Object.values(offer.byCuisine)) };
  } catch (error) {
    if (error instanceof DomainError) return null; // the session has ended
    throw error;
  }
}

export default async function Home() {
  const person = await currentPerson();
  return person ? <Genie key={person.id} userId={person.id} profile={person.profile} cravings={person.cravings} /> : <Welcome />;
}
