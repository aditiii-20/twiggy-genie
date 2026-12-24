import { readFile } from "node:fs/promises";
import { getEnv } from "@/server/config/env";
import { createDatabase, isEmbedded } from "@/server/db/client";
import { migrate } from "@/server/db/migrate";
import { loadDataset } from "@/server/ingest/load";
import { validateDataset, type Issue } from "@/server/ingest/validate";

const MAX_SHOWN = 50;
const readJson = async (file: string): Promise<unknown> => JSON.parse(await readFile(`data/${file}.json`, "utf8"));

function print(title: string, issues: Issue[]) {
  if (issues.length === 0) return;
  console.error(`\n${issues.length} ${title}`);
  for (const i of issues.slice(0, MAX_SHOWN)) console.error(`  ${i.file} ${i.row}: ${i.message}`);
  if (issues.length > MAX_SHOWN) console.error(`  …and ${issues.length - MAX_SHOWN} more`);
}

async function main() {
  // Validate before touching the database.
  const result = validateDataset({ restaurants: await readJson("restaurants"), dishes: await readJson("dishes") });
  print("warning(s)", result.warnings);
  if (!result.ok) {
    print("error(s). Nothing was loaded.", result.errors);
    process.exitCode = 1;
    return;
  }

  const url = getEnv().DATABASE_URL;
  // Say where, so that nobody changes the wrong database. Never the user name or password.
  console.log(`Target: ${isEmbedded(url) ? "the local embedded database" : `${new URL(url).host}${new URL(url).pathname}`}`);
  if (/-pooler\./.test(url)) console.log("Note: this is Neon's pooled address. Neon recommends the direct one for migrations.");
  const { db, close } = createDatabase(url);
  try {
    await migrate(db);
    const report = await loadDataset(db, result.dataset);
    console.log(`Loaded and verified ${report.restaurants} restaurants, ${report.dishes} dishes, ${report.dishAllergens} allergen tags.`);
  } finally {
    await close();
  }
}

main().catch((error: unknown) => {
  const cause = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error("Database setup failed:", cause instanceof Error ? cause.message : cause);
  process.exitCode = 1;
});
