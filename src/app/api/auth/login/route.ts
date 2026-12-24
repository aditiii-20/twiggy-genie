import { getDb } from "@/server/db/client";
import { getProfile, logIn, normaliseEmail } from "@/server/domain/identity/accounts";
import { limitRate } from "@/server/domain/rate-limit";
import { loginBody } from "@/server/http/account-input";
import { respond, WithCookie } from "@/server/http/respond";
import { clientAddress, readJson, requireSameSite, sessionCookie } from "@/server/http/session";

export function POST(request: Request) {
  return respond("POST /api/auth/login", async () => {
    const now = new Date();
    requireSameSite(request);
    const { email, password } = await readJson(request, loginBody);
    await limitRate(getDb(), "login-address", clientAddress(request), now);
    await limitRate(getDb(), "login-email", normaliseEmail(email), now);
    const { userId, token } = await logIn(getDb(), email, password, now);
    return new WithCookie({ profile: await getProfile(getDb(), userId) }, sessionCookie(token));
  });
}
