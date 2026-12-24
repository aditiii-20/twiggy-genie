import { sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { createDatabase } from "@/server/db/client";
import { checkReadiness } from "@/server/health/readiness";

it("opens an in-memory Postgres and answers a query", async () => {
  const { db, close } = createDatabase("pglite:memory://");
  try {
    expect((await checkReadiness(async () => (await db.execute(sql`select 1`), 1))).ready).toBe(true);
  } finally {
    await close();
  }
});

it("is not ready when Postgres refuses the connection", async () => {
  const { db, close } = createDatabase("postgresql://nobody:nothing@127.0.0.1:1/none");
  try {
    expect((await checkReadiness(async () => (await db.execute(sql`select 1`), 1))).ready).toBe(false);
  } finally {
    await close();
  }
});
