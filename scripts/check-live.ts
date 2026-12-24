import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

// Checks a running site from the outside, as a judge would: npm run check:live -- https://your-site.vercel.app
// It creates test users, and places and cancels one test order. Set JUDGE_KEY to run it while restaurants are closed.

const site = process.argv[2]?.replace(/\/$/, "");
if (!site) throw new Error("Usage: npm run check:live -- https://your-site.vercel.app");
const judgeKey = process.env.JUDGE_KEY;

let failed = 0;
function check(name: string, passed: boolean, detail: unknown = "") {
  if (!passed) failed++;
  console.log(`${passed ? "ok  " : "FAIL"} ${name}${detail === "" ? "" : `: ${String(detail)}`}`);
}
const profile = JSON.stringify({ diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 });
const askToken = (headers: Record<string, string> = {}) => fetch(`${site}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: profile });

async function main() {
  const ready = await fetch(`${site}/api/health/ready`);
  const health = await ready.json();
  check("ready, with 3,000 dishes", ready.status === 200 && health.checks.catalog.dishes === 3000, `database answered in ${health.checks.database.latencyMs} ms`);

  const home = await fetch(site!);
  check("security headers", ["content-security-policy", "x-content-type-options", "x-frame-options"].every((h) => home.headers.has(h)));
  if (site!.startsWith("https:")) check("HSTS", home.headers.has("strict-transport-security"));
  check("no CORS", !(await fetch(`${site}/api/health`, { headers: { origin: "https://example.com" } })).headers.has("access-control-allow-origin"));

  check("MCP refuses a request without a token", (await fetch(`${site}/mcp`, { method: "POST" })).status === 401);
  check("a wrong judge key is refused", (await askToken({ "x-judge-key": "wrong" })).status === 401);

  const answer = await (await askToken(judgeKey ? { "x-judge-key": judgeKey } : {})).json();
  check("test token", typeof answer.token === "string", answer.mode ?? "customer rules");

  const client = new Client({ name: "check-live", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${site}/mcp`), { requestInit: { headers: { Authorization: `Bearer ${answer.token}` } } }));
  check("nine tools", (await client.listTools()).tools.length === 9);

  // The answers are checked against each tool's schema by the client.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
    const startedAt = performance.now();
    const result = await client.callTool({ name, arguments: args });
    const [text] = result.content as { text: string }[];
    check(name, !result.isError, result.isError ? text?.text : `${Math.round(performance.now() - startedAt)} ms`);
    return result.structuredContent;
  };
  const found = await call("search_restaurants");
  if (found.total === 0) {
    console.log("     Every restaurant is closed now, so ordering wasn't tested. Run this between 10:00 and 23:00 India time, or set JUDGE_KEY.");
  } else {
    const [restaurant] = found.restaurants;
    const { dish_id } = restaurant.top_matches[0];
    await call("get_menu", { restaurant_id: restaurant.restaurant_id });
    await call("add_to_cart", { dish_id });
    await call("update_cart", { dish_id, quantity: 2 });
    await call("view_cart");
    const { confirmation_id } = await call("preview_order");
    const { order_id } = await call("place_order", { confirmation_id });
    const again = await call("place_order", { confirmation_id });
    check("ordering twice gives the same order", again.order_id === order_id && again.already_placed);
    await call("track_order", { order_id });
    check("cancelled", (await call("cancel_order", { order_id })).status === "CANCELLED");
  }
  await client.close();
  console.log(failed === 0 ? "\nEverything passed." : `\n${failed} check(s) failed.`);
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error: unknown) => {
  console.error("Stopped:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
