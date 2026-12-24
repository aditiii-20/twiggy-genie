export type ErrorCode =
  | "INVALID_INPUT"
  | "UNAUTHENTICATED"
  | "JUDGE_KEY_REJECTED"
  | "LOGIN_FAILED"
  | "EMAIL_TAKEN"
  | "SESSION_REQUIRED"
  | "CROSS_SITE_REQUEST"
  | "RATE_LIMITED"
  | "GENIE_UNAVAILABLE"
  | "TOKEN_NOT_FOUND"
  | "UNKNOWN_CITY"
  | "UNKNOWN_CUISINE"
  | "RESTAURANT_NOT_FOUND"
  | "RESTAURANT_CLOSED"
  | "OUTSIDE_DELIVERY_AREA"
  | "DISH_NOT_FOUND"
  | "DISH_NOT_SAFE"
  | "CONFIRMATION_NOT_FOUND"
  | "CONFIRMATION_EXPIRED"
  | "CART_EMPTY"
  | "CART_CHANGED"
  | "CART_HAS_OTHER_RESTAURANT"
  | "DISH_NOT_IN_CART"
  | "ADDRESS_CHANGED"
  | "PRICE_CHANGED"
  | "HIGH_VALUE_NOT_CONFIRMED"
  | "ORDER_NOT_FOUND"
  | "ORDER_NOT_CANCELLABLE";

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
