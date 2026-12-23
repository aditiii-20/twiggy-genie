import "server-only";
import { sql } from "drizzle-orm";
import { LOCAL_DATABASE_URL } from "@/server/config/env";
import { getDb, isEmbedded } from "@/server/db/client";
import { log } from "@/server/observability/log";

export interface Readiness {
  ready: boolean;
  checks: { database: { ok: boolean; latencyMs: number } };
}

const pingDatabase = async () => {
  await getDb().execute(sql`select 1`);
};

/** Creating the local embedded database takes seconds, once. A live database gets no such grace. */
const defaultTimeoutMs = () => (isEmbedded(process.env.DATABASE_URL || LOCAL_DATABASE_URL) ? 30_000 : 6_000);

/**
 * Can this instance serve real traffic? Bounded by a timeout, so a hung database
 * gives a fast "no" rather than a hung health check. The cause is logged, not returned.
 */
export async function checkReadiness(ping: () => Promise<unknown> = pingDatabase, timeoutMs = defaultTimeoutMs()): Promise<Readiness> {
  const startedAt = performance.now();
  let timer: NodeJS.Timeout | undefined;
  let ok = false;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`no reply in ${timeoutMs} ms`)), timeoutMs);
    });
    await Promise.race([ping(), timeout]);
    ok = true;
  } catch (error) {
    log("error", "health.database_unavailable", { error });
  } finally {
    clearTimeout(timer);
  }
  return { ready: ok, checks: { database: { ok, latencyMs: Math.round(performance.now() - startedAt) } } };
}
