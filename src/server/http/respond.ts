import "server-only";
import { DomainError, type ErrorCode } from "@/server/domain/errors";
import { RateLimited } from "@/server/domain/rate-limit";
import { log } from "@/server/observability/log";

const STATUS: Record<ErrorCode, number> = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  JUDGE_KEY_REJECTED: 401,
  LOGIN_FAILED: 401,
  EMAIL_TAKEN: 409,
  SESSION_REQUIRED: 403,
  CROSS_SITE_REQUEST: 403,
  RATE_LIMITED: 429,
  GENIE_UNAVAILABLE: 503,
  TOKEN_NOT_FOUND: 404,
  UNKNOWN_CITY: 400,
  UNKNOWN_CUISINE: 400,
  RESTAURANT_NOT_FOUND: 404,
  RESTAURANT_CLOSED: 409,
  OUTSIDE_DELIVERY_AREA: 409,
  DISH_NOT_FOUND: 404,
  DISH_NOT_SAFE: 409,
  CONFIRMATION_NOT_FOUND: 404,
  CONFIRMATION_EXPIRED: 409,
  CART_EMPTY: 409,
  CART_CHANGED: 409,
  CART_HAS_OTHER_RESTAURANT: 409,
  DISH_NOT_IN_CART: 404,
  ADDRESS_CHANGED: 409,
  PRICE_CHANGED: 409,
  HIGH_VALUE_NOT_CONFIRMED: 409,
  ORDER_NOT_FOUND: 404,
  ORDER_NOT_CANCELLABLE: 409,
};

const send = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** A result that also sets a cookie. */
export class WithCookie {
  constructor(
    readonly body: unknown,
    readonly cookie: string,
  ) {}
}

/** Runs a handler and sends what it returns as JSON, unless it is a response already; expected failures become typed errors and bugs become an opaque, logged 500. */
export async function respond(route: string, work: () => Promise<unknown>): Promise<Response> {
  try {
    const result = await work();
    if (result instanceof Response) return result; // a stream
    return result instanceof WithCookie ? send(result.body, 200, { "Set-Cookie": result.cookie }) : send(result);
  } catch (error) {
    if (error instanceof DomainError) {
      const { code, message, details } = error;
      return send({ error: { code, message, ...(details === undefined ? {} : { details }) } }, STATUS[code], error instanceof RateLimited ? { "Retry-After": String(error.retryAfterSeconds) } : {});
    }
    log("error", "http.unhandled", { route, error });
    return send({ error: { code: "INTERNAL", message: "Something went wrong on our side." } }, 500);
  }
}
