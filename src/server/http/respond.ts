import "server-only";
import { DomainError, type ErrorCode } from "@/server/domain/errors";
import { log } from "@/server/observability/log";

const STATUS: Record<ErrorCode, number> = { INVALID_INPUT: 400, UNKNOWN_CITY: 400, UNKNOWN_CUISINE: 400, RESTAURANT_NOT_FOUND: 404, RESTAURANT_CLOSED: 409 };

const send = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** Runs a handler; expected failures become typed errors and bugs become an opaque, logged 500. */
export async function respond(route: string, work: () => Promise<unknown>): Promise<Response> {
  try {
    return send(await work());
  } catch (error) {
    if (error instanceof DomainError) {
      const { code, message, details } = error;
      return send({ error: { code, message, ...(details === undefined ? {} : { details }) } }, STATUS[code]);
    }
    log("error", "http.unhandled", { route, error });
    return send({ error: { code: "INTERNAL", message: "Something went wrong on our side." } }, 500);
  }
}
