import "server-only";
import type { UIMessage } from "ai";

/**
 * Did the person just say yes to an order they were shown? Decided here, by code, from the
 * conversation's structure. The model is never asked, so nothing it reads can talk it into ordering.
 */
export interface Approval {
  confirmationId: string;
  /** This is the second yes, given after being asked again because of the amount. */
  highValue: boolean;
}

const YES = new Set(
  "yes yeah yea yep yup ya sure ok okay okey k confirm confirmed proceed perfect correct haan haa han ha haanji ji jee bilkul theek thik sahi chalega 👍 ✅ हाँ हां हा जी ठीक सही बिल्कुल बिलकुल यस ओके".split(" "),
);
/** Words that may come along with a yes without changing what it means. */
const FILLER = new Set(
  "please pls plz place the this that it order now go ahead do so sounds looks good great fine thanks thank you i want to am is all right alright just genie kar karo kardo do dijiye hai hain he h mera है हैं कर दो दीजिए दीजिये करो करें ऑर्डर आर्डर प्लेस यह ये इसे मेरा प्लीज धन्यवाद".split(" "),
);
/** Complete answers that contain no word from YES. */
const PHRASES = new Set(["go ahead", "do it", "place it", "place order", "place the order", "place my order", "order it", "order now", "order kar do", "kar do", "looks good", "sounds good", "all good", "please do", "book it", "कर दो", "कर दीजिए", "ऑर्डर कर दो", "आर्डर कर दो"]);

/**
 * True only for a plain yes. "Yes, but make it two" is a change, not an approval, so any word we
 * don't know turns it into a no. The person is then simply asked again.
 */
export function isPlainYes(text: string): boolean {
  const clean = text.normalize("NFC").toLowerCase().replace(/[.,!।'’"]+/g, " ").replace(/\s+/g, " ").trim();
  if (clean === "" || clean.length > 80 || clean.includes("?")) return false;
  if (PHRASES.has(clean)) return true;
  const words = clean.split(" ");
  return words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || FILLER.has(w));
}

const textOf = (message: UIMessage) => message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).join(" ");

interface ToolRun {
  name: string;
  output: Record<string, unknown>;
}
/** The tools a message ran, oldest first. */
export const toolRuns = (message: UIMessage): ToolRun[] =>
  message.parts.flatMap((p) =>
    p.type === "dynamic-tool" && p.state === "output-available" && typeof p.output === "object" && p.output !== null ? [{ name: p.toolName, output: p.output as Record<string, unknown> }] : [],
  );

const errorCode = (run: ToolRun) => (run.output.error as { code?: string } | undefined)?.code;
const CHANGES_CART = new Set(["add_to_cart", "update_cart"]);

export function findApproval(messages: readonly UIMessage[]): Approval | null {
  const last = messages.at(-1);
  const shown = messages.at(-2);
  if (last?.role !== "user" || shown?.role !== "assistant" || !isPlainYes(textOf(last))) return null;

  const runs = toolRuns(shown);
  const latest = runs.findLastIndex((r) => (r.name === "preview_order" && errorCode(r) === undefined) || (r.name === "place_order" && errorCode(r) === "HIGH_VALUE_NOT_CONFIRMED"));
  if (latest === -1 || runs.slice(latest + 1).some((r) => CHANGES_CART.has(r.name))) return null;

  const run = runs[latest]!;
  const confirmationId = run.name === "preview_order" ? run.output.confirmation_id : run.output.asked_again_for;
  return typeof confirmationId === "string" ? { confirmationId, highValue: run.name === "place_order" } : null;
}
