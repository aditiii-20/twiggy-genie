import { getDb } from "@/server/db/client";
import { revokeAssistantToken } from "@/server/domain/identity/tokens";
import { respond } from "@/server/http/respond";
import { requireOwner, uuidOr } from "@/server/http/session";

export function DELETE(request: Request, { params }: RouteContext<"/api/me/tokens/[id]">) {
  return respond("DELETE /api/me/tokens/[id]", async () => {
    const { userId } = await requireOwner(request, getDb(), new Date());
    await revokeAssistantToken(getDb(), userId, uuidOr("TOKEN_NOT_FOUND", (await params).id));
    return { ok: true };
  });
}
