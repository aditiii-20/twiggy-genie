import "server-only";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { PgDialect, PgSession } from "drizzle-orm/pg-core";
import type { Database } from "./client";

/** Applies pending migrations from ./drizzle. Safe to repeat. */
export async function migrate(db: Database): Promise<void> {
  // The same call drizzle's per-driver migrators make; using it directly keeps us driver-neutral.
  const { dialect, session } = db as unknown as { dialect: PgDialect; session: PgSession };
  await dialect.migrate(readMigrationFiles({ migrationsFolder: "./drizzle" }), session, { migrationsFolder: "./drizzle" });
}
