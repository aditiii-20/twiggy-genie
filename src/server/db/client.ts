import "server-only";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { attachDatabasePool } from "@vercel/functions/db-connections";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { Pool } from "pg";
import { getEnv } from "@/server/config/env";
import { log } from "@/server/observability/log";

/** The driver-neutral type the rest of the app uses. */
export type Database = PgDatabase<PgQueryResultHKT>;

export interface DatabaseHandle {
  db: Database;
  close: () => Promise<void>;
}

const PGLITE_PREFIX = "pglite:";

export const isEmbedded = (url: string) => url.startsWith(PGLITE_PREFIX);

export function createDatabase(url: string): DatabaseHandle {
  if (isEmbedded(url)) {
    const location = url.slice(PGLITE_PREFIX.length);
    if (!location.includes("://")) mkdirSync(dirname(location), { recursive: true });
    const client = new PGlite(location);
    return { db: drizzlePglite(client), close: () => client.close() };
  }

  const pool = new Pool({
    connectionString: url,
    max: 5, // each serverless instance has its own pool, so keep it small
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 5_000,
  });
  // Without a listener, a dropped idle connection would crash the process.
  pool.on("error", (error) => log("error", "db.idle_connection_error", { error }));
  // Vercel pauses an idle instance, and its timers with it. This closes idle connections first,
  // so they don't pile up at the database or go stale. It does nothing anywhere else.
  attachDatabasePool(pool);
  return { db: drizzlePg(pool), close: () => pool.end() };
}

// Dev hot-reload re-evaluates modules; keeping the handle on globalThis avoids
// leaking pools, and avoids opening the same PGlite folder twice.
const store = globalThis as typeof globalThis & { __twiggyDb?: DatabaseHandle };

export function getDb(): Database {
  return (store.__twiggyDb ??= createDatabase(getEnv().DATABASE_URL)).db;
}
