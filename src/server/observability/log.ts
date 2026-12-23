import "server-only";

type Level = "info" | "warn" | "error";

/**
 * The innermost cause. Drizzle wraps driver errors in "Failed query: … params: …", which
 * hides the reason and would write bound values (emails, token hashes) to the logs.
 */
function describe(error: unknown): string {
  let current = error;
  for (let depth = 0; depth < 5 && current instanceof Error && current.cause !== undefined; depth++) current = current.cause;
  if (!(current instanceof Error)) return String(current);
  const code = "code" in current ? String(current.code) : "";
  return [code, current.message].filter(Boolean).join(": ") || current.name;
}

/** One JSON object per line: searchable in Vercel logs without a logging library. */
export function log(level: Level, event: string, fields: Record<string, unknown> = {}): void {
  const { error, ...rest } = fields;
  const entry = {
    time: new Date().toISOString(),
    level,
    event,
    ...rest,
    ...(error === undefined ? {} : { error: describe(error) }),
  };
  console[level](JSON.stringify(entry));
}
