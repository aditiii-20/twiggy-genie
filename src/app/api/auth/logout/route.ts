import { getDb } from "@/server/db/client";
import { endSession } from "@/server/domain/identity/tokens";
import { respond, WithCookie } from "@/server/http/respond";
import { readSessionCookie, requireSameSite, sessionCookie } from "@/server/http/session";

/** Ends the session on the server too, so a copied cookie stops working. */
export function POST(request: Request) {
  return respond("POST /api/auth/logout", async () => {
    requireSameSite(request);
    const token = readSessionCookie(request);
    if (token) await endSession(getDb(), token);
    return new WithCookie({ ok: true }, sessionCookie(""));
  });
}
