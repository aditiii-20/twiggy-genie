import { getDb } from "@/server/db/client";
import { createToken, listAssistantTokens } from "@/server/domain/identity/tokens";
import { newToken } from "@/server/http/account-input";
import { respond } from "@/server/http/respond";
import { readJson, requireOwner } from "@/server/http/session";

export function GET(request: Request) {
  return respond("GET /api/me/tokens", async () => {
    const now = new Date();
    const { userId } = await requireOwner(request, getDb(), now);
    return { tokens: await listAssistantTokens(getDb(), userId, now) };
  });
}

/** For connecting an AI assistant. The token is shown this once. */
export function POST(request: Request) {
  return respond("POST /api/me/tokens", async () => {
    const now = new Date();
    const { userId } = await requireOwner(request, getDb(), now);
    const { label } = await readJson(request, newToken);
    return createToken(getDb(), userId, "assistant", now, { label });
  });
}
