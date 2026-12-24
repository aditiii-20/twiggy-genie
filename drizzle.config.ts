import { defineConfig } from "drizzle-kit";

// Only used by `npm run db:generate`, which writes SQL files and needs no database.
export default defineConfig({ dialect: "postgresql", schema: "./src/server/db/schema.ts", out: "./drizzle" });
