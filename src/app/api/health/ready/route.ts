import { checkReadiness } from "@/server/health/readiness";

export const dynamic = "force-dynamic";

/** Readiness: dependencies answer. 503 tells monitors and deploy checks to hold traffic. */
export async function GET() {
  const result = await checkReadiness();
  return Response.json(result, { status: result.ready ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
