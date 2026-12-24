export type ErrorCode =
  | "INVALID_INPUT"
  | "UNAUTHENTICATED"
  | "JUDGE_KEY_REJECTED"
  | "UNKNOWN_CITY"
  | "UNKNOWN_CUISINE"
  | "RESTAURANT_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "OUTSIDE_DELIVERY_AREA"
  | "DISH_NOT_FOUND"
  | "DISH_NOT_SAFE"
  | "CONFIRMATION_NOT_FOUND"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "PRICE_CHANGED"
  | "HIGH_VALUE_NOT_CONFIRMED";

/** An expected failure the caller can act on. Anything else is a bug and is reported as a 500. */
export class DomainError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "DomainError";
  }
}
