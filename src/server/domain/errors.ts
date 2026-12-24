export type ErrorCode = "INVALID_INPUT" | "UNKNOWN_CITY" | "UNKNOWN_CUISINE" | "RESTAURANT_NOT_FOUND" | "RESTAURANT_CLOSED";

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
