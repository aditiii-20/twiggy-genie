import { headers } from "next/headers";
import { getDb } from "@/server/db/client";
import { getProfile } from "@/server/domain/identity/accounts";
import { DomainError } from "@/server/domain/errors";
import { optionalDiner } from "@/server/http/session";
import { Genie } from "./genie/Genie";
import { Welcome } from "./genie/Welcome";

export const dynamic = "force-dynamic";

async function currentPerson() {
  const cookie = (await headers()).get("cookie");
  if (!cookie) return null;
  try {
    const diner = await optionalDiner(new Request("http://internal/", { headers: { cookie } }), getDb(), new Date());
    return diner && { id: diner.userId, profile: await getProfile(getDb(), diner.userId) };
  } catch (error) {
    if (error instanceof DomainError) return null; // the session has ended
    throw error;
  }
}

export default async function Home() {
  const person = await currentPerson();
  return person ? <Genie key={person.id} userId={person.id} profile={person.profile} /> : <Welcome />;
}
