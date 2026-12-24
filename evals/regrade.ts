import { readFileSync } from "node:fs";
import { intents, unavailable } from "./dataset";

// Applies today's rule about unavailable food to an earlier run: npx tsx evals/regrade.ts evals/results/run-1.json
const run = JSON.parse(readFileSync(process.argv[2]!, "utf8")) as { id: number; passed: boolean; conversation: { reply: string }[] }[];
const bad = run.flatMap((r) => {
  const foods = [...new Set(r.conversation.flatMap((s) => unavailable(intents.find((i) => i.id === r.id)!, s.reply)))];
  return foods.length > 0 ? [{ id: r.id, passed: r.passed, foods }] : [];
});
for (const b of bad) console.log(`#${b.id}: ${b.foods.join(", ")}`);
console.log(`${run.filter((r) => r.passed).length} of ${run.length} passed then. With this rule: ${run.filter((r) => r.passed && !bad.some((b) => b.id === r.id)).length}.`);
