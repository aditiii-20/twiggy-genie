import { getDb } from "@/server/db/client";
import { getProfile, startDemo } from "@/server/domain/identity/accounts";
import { limitRate } from "@/server/domain/rate-limit";
import { demoBody } from "@/server/http/account-input";
import { respond, WithCookie } from "@/server/http/respond";
import { clientAddress, readJson, requireSameSite, sessionCookie } from "@/server/http/session";

export function POST(request: Request) {
  return respond("POST /api/auth/demo", async () => {
    const now = new Date();
    requireSameSite(request);
    const profile = await readJson(request, demoBody);
    await limitRate(getDb(), "demo", clientAddress(request), now);
    const { userId, token } = await startDemo(getDb(), profile, now);
    return new WithCookie({ profile: await getProfile(getDb(), userId) }, sessionCookie(token));
  });
}
