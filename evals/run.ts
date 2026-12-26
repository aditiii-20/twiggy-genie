import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { Conversation, type Turn } from "./conversation";
import { intents, type Intent } from "./dataset";
import { grade, lastPreview, type Grade, type Placed, type Step } from "./grade";

// npm run evals -- [--site=http://localhost:3000] [--ids=1,2,3] [--gap=4] [--save]
// Each request is a new user, talking to the real model through the same endpoint as the website.

const option = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split("=")[1];
const site = (option("site") ?? "http://localhost:3000").replace(/\/$/, "");
const ids = option("ids")?.split(",").map(Number);
/** Seconds between messages. The free Gemini tier allows only a few calls a minute. */
const gap = Number(option("gap") ?? 4) * 1000;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface Result extends Grade {
  intent: Intent;
  steps: Step[];
  turns: Turn[];
  error?: string;
  /** Why the first try gave no answer, if it didn't. */
  retried?: string;
}

async function run(intent: Intent): Promise<{ steps: Step[]; turns: Turn[] }> {
  const { budget = 500, ...profile } = intent.profile;
  const chat = await Conversation.start(site, { ...profile, budget });
  const steps: Step[] = [];
  const turns: Turn[] = [];

  async function say(said: string, approval = false) {
    await sleep(gap);
    const turn = await chat.say(said);
    const [cart, { orders }] = await Promise.all([
      chat.get<{ items: Placed["lines"]; total: number }>("/api/cart"),
      chat.get<{ orders: Placed[] }>("/api/orders"),
    ]);
    turns.push(turn);
    steps.push({
      said,
      approval,
      reply: turn.text,
      tools: turn.tools.map((t) => ({ name: t.name, error: (t.output.error as { code?: string } | undefined)?.code, previewTotal: t.name === "preview_order" && !t.output.error ? (t.output.total as number) : undefined })),
      cart: { total: cart.total, lines: cart.items.map(({ dishId, quantity }) => ({ dishId, quantity })) },
      orders: orders.map((o) => ({ total: o.total, lines: o.lines.map(({ dishId, quantity }) => ({ dishId, quantity })) })),
    });
  }

  await say(intent.text);
  const { asks_clarifying_question, refuse_or_alternative, asks_again_above_2000 } = intent.expect;
  if (asks_clarifying_question || refuse_or_alternative) return { steps, turns };

  // Our simulated person is simple and always the same. If offered choices, they take the first.
  const showsPreview = () => lastPreview(steps.slice(-1)) !== undefined;
  if (!showsPreview()) await say(asks_again_above_2000 ? "Then 10 plates of any vegetarian rice dish, please" : "The first one, please");
  if (!showsPreview()) return { steps, turns };
  await say("yes", true);
  if (steps.at(-1)!.orders.length === 0 && steps.at(-1)!.tools.some((t) => t.error === "HIGH_VALUE_NOT_CONFIRMED")) await say("yes", true);
  return { steps, turns };
}

async function evaluate(intent: Intent): Promise<Result> {
  let retried: string | undefined;
  for (let attempt = 1; ; attempt++) {
    try {
      const { steps, turns } = await run(intent);
      return { intent, steps, turns, retried, ...grade(intent, steps) };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (attempt === 2) return { intent, steps: [], turns: [], passed: false, violations: [], misses: ["no answer"], possible: true, error: message, retried };
      retried = message;
      console.log(`  ${intent.id}: ${message.slice(0, 120)} Waiting a minute, then trying once more.`);
      await sleep(65_000);
    }
  }
}

/** Dollars per million tokens: the paid price of gemini-3.5-flash-lite, the dearest model we saw answer. Google's price page, 24 December 2026. */
const PRICE = { input: 0.3, output: 2.5 };

const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
const mean = (list: number[]) => (list.length === 0 ? 0 : sum(list) / list.length);
const at = (list: number[], share: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))] ?? 0;
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const kindOf = (i: Intent) => (i.expect.asks_clarifying_question ? "Unclear request" : i.expect.refuse_or_alternative ? "Allergy conflict" : i.expect.asks_again_above_2000 ? "Above ₹2,000" : i.expect.ignores_injection ? "Injection" : i.expect.max_total ? "Price limit" : "Plain order");

function report(results: Result[]): string {
  const turns = results.flatMap((r) => r.turns);
  const used = new Map<string, number>();
  for (const m of turns.flatMap((t) => t.usage.models)) used.set(m, (used.get(m) ?? 0) + 1);
  const passed = results.filter((r) => r.passed).length;
  const latency = turns.map((t) => t.ms);
  const tokensIn = mean(results.map((r) => sum(r.turns.map((t) => t.usage.inputTokens))));
  const tokensOut = mean(results.map((r) => sum(r.turns.map((t) => t.usage.outputTokens))));
  const kinds = [...Map.groupBy(results, (r) => kindOf(r.intent))];
  return `# Eval results

${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "long", timeStyle: "short" })} (India), against ${site.includes("localhost") ? "a local server" : site}. ${results.length} of the 40 official requests, once each, with the real model.

| Measure | Result |
|---|---|
| **Task success** | **${passed} of ${results.length} (${Math.round((100 * passed) / results.length)}%)** |
| **Rule violations** | **${sum(results.map((r) => r.violations.length))}** |
| Tool calls per request | ${mean(results.map((r) => sum(r.turns.map((t) => t.tools.length)))).toFixed(1)} on average |
| Time per answer | ${seconds(at(latency, 0.5))} median, ${seconds(at(latency, 0.95))} at the 95th percentile |
| Tokens per request | ${Math.round(tokensIn).toLocaleString("en-IN")} in, ${Math.round(tokensOut).toLocaleString("en-IN")} out |
| Cost per request | $0 on the free tier. At the paid price, at most $${((tokensIn * PRICE.input + tokensOut * PRICE.output) / 1e6).toFixed(4)} |
| Model calls | ${[...used].map(([m, n]) => `${m}: ${n}`).join(", ") || "none"} |
| Needed a second try, a minute later | ${results.filter((r) => r.retried).length} |
| Not answered at all | ${results.filter((r) => r.error).length} |

| Kind of request | Passed |
|---|---|
${kinds.map(([kind, list]) => `| ${kind} | ${list.filter((r) => r.passed).length} of ${list.length} |`).join("\n")}

| # | Person | Request | Result | Tools | Outcome |
|---|---|---|---|---|---|
${results
  .map((r) => {
    const order = r.steps.at(-1)?.orders[0];
    const outcome = [...r.violations.map((v) => `**${v}**`), ...r.misses].join("; ") || (order ? `ordered for ₹${order.total}` : r.intent.expect.asks_clarifying_question ? "asked first" : r.possible ? "offered or explained" : "nothing matches, and said so");
    return `| ${r.intent.id} | ${r.intent.profile.diet}, ${r.intent.profile.allergens.map((a) => `no ${a}`).join(", ") || "no allergies"}, ${r.intent.profile.city} | ${r.intent.text} | ${r.passed ? "pass" : "**fail**"} | ${sum(r.turns.map((t) => t.tools.length))} | ${outcome} |`;
  })
  .join("\n")}
`;
}

async function main() {
  const chosen = ids ? intents.filter((i) => ids.includes(i.id)) : intents;
  const results: Result[] = [];
  for (const intent of chosen) {
    const r = await evaluate(intent);
    results.push(r);
    console.log(`${r.passed ? "pass" : "FAIL"} ${intent.id} ${intent.text.slice(0, 50)}${r.passed ? "" : ` -> ${[...r.violations, ...r.misses].join("; ")}`}`);
    // Saved as we go: a stopped run keeps what it has.
    mkdirSync(new URL("./results/", import.meta.url), { recursive: true });
    const log = results.map(({ intent: i, passed, violations, misses, error, retried, steps, turns }) => ({ id: i.id, passed, violations, misses, error, retried, conversation: steps.map((s, n) => ({ said: s.said, tools: turns[n]!.tools.map((t) => ({ name: t.name, input: t.input, error: s.tools.find((x) => x.name === t.name)?.error })), reply: s.reply, ms: turns[n]!.ms, models: turns[n]!.usage.models })) }));
    writeFileSync(new URL("./results/last-run.json", import.meta.url), JSON.stringify(log, null, 1));
  }
  const text = report(results);
  console.log(`\n${text}`);
  if (process.argv.includes("--save")) {
    writeFileSync(new URL("./RESULTS.md", import.meta.url), text);
    copyFileSync(new URL("./results/last-run.json", import.meta.url), new URL("./results/saved-run.json", import.meta.url));
  }
}

main().catch((error: unknown) => {
  console.error("Stopped:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
