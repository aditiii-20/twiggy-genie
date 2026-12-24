import { getDb } from "@/server/db/client";
import { getProfile, updateProfile } from "@/server/domain/identity/accounts";
import { profileChanges } from "@/server/http/account-input";
import { respond } from "@/server/http/respond";
import { readJson, requireOwner } from "@/server/http/session";

export function GET(request: Request) {
  return respond("GET /api/me", async () => {
    const { userId } = await requireOwner(request, getDb(), new Date());
    return { profile: await getProfile(getDb(), userId) };
  });
}

export function PATCH(request: Request) {
  return respond("PATCH /api/me", async () => {
    const { userId } = await requireOwner(request, getDb(), new Date());
    return { profile: await updateProfile(getDb(), userId, await readJson(request, profileChanges)) };
  });
}
