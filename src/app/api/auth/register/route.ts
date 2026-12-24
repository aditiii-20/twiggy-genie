import { getDb } from "@/server/db/client";
import { getProfile, register } from "@/server/domain/identity/accounts";
import { limitRate } from "@/server/domain/rate-limit";
import { registerBody } from "@/server/http/account-input";
import { respond, WithCookie } from "@/server/http/respond";
import { clientAddress, readJson, requireSameSite, sessionCookie } from "@/server/http/session";

export function POST(request: Request) {
  return respond("POST /api/auth/register", async () => {
    const now = new Date();
    requireSameSite(request);
    const { email, password, ...profile } = await readJson(request, registerBody);
    await limitRate(getDb(), "register", clientAddress(request), now);
    const { userId, token } = await register(getDb(), email, password, profile, now);
    return new WithCookie({ profile: await getProfile(getDb(), userId) }, sessionCookie(token));
  });
}
