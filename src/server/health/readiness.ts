import "server-only";
import { count } from "drizzle-orm";
import { getEnv } from "@/server/config/env";
import { getDb, isEmbedded } from "@/server/db/client";
import { dishes } from "@/server/db/schema";
import { log } from "@/server/observability/log";

export interface Readiness {
  ready: boolean;
  checks: { database: { ok: boolean; latencyMs: number }; catalog: { ok: boolean; dishes: number } };
}

/** One query proves the connection, the migrations and that the menu data is loaded. */
const countDishes = async () => (await getDb().select({ total: count() }).from(dishes))[0]?.total ?? 0;

/** Creating the local embedded database takes seconds, once. A live database gets no such grace. */
const defaultTimeoutMs = () => (isEmbedded(getEnv().DATABASE_URL) ? 30_000 : 6_000);

/**
 * Can this instance serve real traffic? Bounded by a timeout, so a hung database
 * gives a fast "no" rather than a hung health check. The cause is logged, not returned.
 */
export async function checkReadiness(countInCatalog: () => Promise<number> = countDishes, timeoutMs?: number): Promise<Readiness> {
  const startedAt = performance.now();
  let timer: NodeJS.Timeout | undefined;
  let ok = false;
  let total = 0;
  try {
    const limit = timeoutMs ?? defaultTimeoutMs(); // inside the try: bad settings mean "not ready", not a crash
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no reply in ${limit} ms`)), limit);
    });
    total = await Promise.race([countInCatalog(), timeout]);
    ok = true;
  } catch (error) {
    log("error", "health.database_unavailable", { error });
  } finally {
    clearTimeout(timer);
  }
  return {
    ready: ok && total > 0,
    checks: { database: { ok, latencyMs: Math.round(performance.now() - startedAt) }, catalog: { ok: total > 0, dishes: total } },
  };
}
