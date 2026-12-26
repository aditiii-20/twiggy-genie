import type { DynamicToolUIPart } from "ai";
import { rupees } from "./api";

type Data = Record<string, unknown>;
const list = (v: unknown) => (Array.isArray(v) ? v.join(", ") : "");

/** Says in plain words what Genie asked for. */
function asked(name: string, a: Data): string {
  const bits = {
    search_restaurants: [a.dish && `“${a.dish}”`, a.cuisine, a.restaurant && `at “${a.restaurant}”`, a.min_spice && `spice ${a.min_spice}+`, a.max_spice !== undefined && `spice up to ${a.max_spice}`, a.max_price && `up to ₹${a.max_price}`, a.max_eta_minutes && `within ${a.max_eta_minutes} min`, a.min_rating && `rated ${a.min_rating}+`, list(a.avoid_allergens) && `no ${list(a.avoid_allergens)}`],
    get_menu: [a.dish && `“${a.dish}”`, a.max_price && `up to ₹${a.max_price}`, a.max_spice !== undefined && `spice up to ${a.max_spice}`],
    update_cart: [a.quantity === 0 ? "remove one dish" : `quantity ${a.quantity}`],
  }[name];
  return bits?.filter(Boolean).join(", ") ?? "";
}

const LABELS: Record<string, [doing: string, done: string]> = {
  search_restaurants: ["Searching restaurants", "Searched restaurants"],
  get_menu: ["Reading a menu", "Read a menu"],
  add_to_cart: ["Adding to your cart", "Added to your cart"],
  update_cart: ["Changing your cart", "Changed your cart"],
  view_cart: ["Looking at your cart", "Looked at your cart"],
  preview_order: ["Checking the order", "Checked the order"],
  place_order: ["Placing your order", "Placed your order"],
  track_order: ["Checking your order", "Checked your order"],
  cancel_order: ["Cancelling", "Cancelled the order"],
};

function found(name: string, o: Data): string {
  if (name === "search_restaurants") return o.total === 0 ? "nothing matched" : `${o.total} ${o.total === 1 ? "restaurant" : "restaurants"}`;
  if (name === "get_menu") return `${(o.dishes as unknown[] | undefined)?.length ?? 0} dishes you can eat${o.hidden_for_safety ? `, ${o.hidden_for_safety} hidden for your diet` : ""}`;
  if (typeof o.total === "number") return rupees(o.total);
  return "";
}

/** One step of Genie's work. Closed, it is a sentence. Open, it shows exactly what was sent and received. */
export function TraceStep({ part }: { part: DynamicToolUIPart }) {
  const input = (part.input ?? {}) as Data;
  const output = part.state === "output-available" ? (part.output as Data) : undefined;
  const refusal = part.state === "output-error" ? { message: "This step failed." } : (output?.error as { message: string } | undefined);
  const [doing, done] = LABELS[part.toolName] ?? [part.toolName, part.toolName];
  const finished = output !== undefined || refusal !== undefined;
  const details = asked(part.toolName, input);
  return (
    <details className="group text-sm">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 rounded py-0.5 text-muted hover:text-ink [&::-webkit-details-marker]:hidden">
        <span aria-hidden className={`mt-1 size-2 shrink-0 self-start translate-y-1 rounded-full ${refusal ? "bg-bad" : finished ? "bg-ok" : "animate-pulse bg-marigold"}`} />
        <span>
          <span className="font-medium">{refusal ? doing : finished ? done : `${doing}…`}</span>
          {details && <span>: {details}</span>}
          {refusal ? <span className="text-bad"> — {refusal.message}</span> : output && found(part.toolName, output) && <span> → {found(part.toolName, output)}</span>}
        </span>
        <span aria-hidden className="ml-auto shrink-0 text-xs underline decoration-muted/50 underline-offset-2 group-open:hidden">details</span>
      </summary>
      <div className="mb-2 ml-4 mt-1 overflow-hidden rounded-lg border border-line bg-card">
        <p className="border-b border-line px-3 py-1.5 font-mono text-xs">{part.toolName}</p>
        <pre tabIndex={0} aria-label={`What ${part.toolName} sent and received`} className="max-h-64 overflow-auto px-3 py-2 font-mono text-xs leading-relaxed">
          {JSON.stringify({ sent: input, received: output ?? null }, null, 2)}
        </pre>
      </div>
    </details>
  );
}
