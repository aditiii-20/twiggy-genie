"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useCallback, useEffect, useRef, useState } from "react";
import { api, describeError, rupees, type Cart, type Order, type Profile } from "./api";
import { CartPanel } from "./CartPanel";
import { Preview, SecondYes, type PreviewData } from "./Preview";
import { RichText } from "./RichText";
import { TraceStep } from "./Trace";

const DIET: Record<string, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eats eggs, no meat", nonveg: "Eats everything" };
const IDEAS = ["Something spicy under ₹300, within 30 minutes", "A light dinner for two", "Kuch meetha chahiye, 200 ke andar", "What’s good near me right now?"];

const isTool = (p: UIMessage["parts"][number]): p is DynamicToolUIPart => p.type === "dynamic-tool";
const finishedTools = (messages: UIMessage[]) => messages.reduce((n, m) => n + m.parts.filter((p) => isTool(p) && p.state === "output-available").length, 0);

function readError(error: Error): string {
  try {
    return describeError(JSON.parse(error.message));
  } catch {
    return error.message;
  }
}

function Message({ message, active, onSay }: { message: UIMessage; active: boolean; onSay: (text: string) => void }) {
  if (message.role === "user") {
    return <div className="settle ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-marigold/35 px-4 py-2.5">{message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</div>;
  }
  const tools = message.parts.filter(isTool);
  const lastPreview = tools.findLast((t) => t.toolName === "preview_order" && t.state === "output-available" && !(t.output as { error?: unknown }).error);
  const askedAgain = tools.findLast((t) => t.toolName === "place_order" && t.state === "output-available" && (t.output as { error?: { code: string } }).error?.code === "HIGH_VALUE_NOT_CONFIRMED");
  return (
    <div className="space-y-2">
      {tools.length > 0 && <div className="border-l-2 border-line pl-3">{tools.map((t) => <TraceStep key={t.toolCallId} part={t} />)}</div>}
      {lastPreview?.state === "output-available" && <Preview data={lastPreview.output as PreviewData} active={active && !askedAgain} onSay={onSay} />}
      {message.parts.map((p, i) => (p.type === "text" && p.text.trim() ? <RichText key={i} text={p.text} /> : null))}
      {active && askedAgain?.state === "output-available" && <SecondYes total={(askedAgain.output as { error: { details: { total: number } } }).error.details.total} onSay={onSay} />}
    </div>
  );
}

export function Genie({ userId, profile }: { userId: string; profile: Profile }) {
  const { messages, setMessages, sendMessage, status, error, stop, clearError } = useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) });
  const [input, setInput] = useState("");
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const working = status === "submitted" || status === "streaming";
  const saved = `genie:${userId}`;

  // The cart always comes from the server. What the chat says about it is never used.
  const refresh = useCallback(async () => {
    try {
      const [nextCart, { orders }] = await Promise.all([api<Cart>("GET", "/api/cart"), api<{ orders: Order[] }>("GET", "/api/orders")]);
      setCart(nextCart);
      setOrder(orders[0] ?? null);
    } catch {
      // Keep showing the last known state. The next refresh will try again.
    }
  }, []);

  const toolsDone = finishedTools(messages);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the server; nothing is set synchronously
    void refresh();
  }, [refresh, toolsDone]);

  const moving = order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, [moving, refresh]);

  // A reload keeps the conversation, in this tab only.
  useEffect(() => {
    try {
      const old = sessionStorage.getItem(saved);
      if (old) setMessages(JSON.parse(old) as UIMessage[]);
    } catch {}
  }, [saved, setMessages]);
  useEffect(() => {
    if (status !== "ready" || messages.length === 0) return;
    try {
      sessionStorage.setItem(saved, JSON.stringify(messages.slice(-40)));
    } catch {}
  }, [messages, status, saved]);

  useEffect(() => {
    if (messages.length > 0) void end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, status]);

  function say(text: string) {
    if (!text.trim() || working) return;
    clearError();
    void sendMessage({ text: text.trim() });
    setInput("");
  }
  async function leave() {
    sessionStorage.removeItem(saved);
    await api("POST", "/api/auth/logout").catch(() => {});
    window.location.reload();
  }

  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return (
    <div className="mx-auto flex h-dvh max-w-6xl flex-col px-4 sm:px-6">
      <header className="flex items-center justify-between gap-4 border-b border-line py-3">
        <p className="font-display text-2xl font-bold">Twiggy <span className="text-chili">Genie</span></p>
        <div className="flex items-center gap-4 text-sm">
          <p className="hidden text-muted sm:block">
            {DIET[profile.diet]}{profile.allergens.length > 0 && `, no ${profile.allergens.join(", ").replaceAll("_", " ")}`}, {profile.city}
          </p>
          <button onClick={leave} className="font-medium underline underline-offset-4">{profile.email ? "Log out" : "Leave demo"}</button>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 gap-8 lg:grid-cols-[1fr_21rem]">
        <main className="flex min-h-0 flex-col">
          <div className="min-h-0 flex-1 overflow-y-auto py-6 pr-1">
            {messages.length === 0 ? (
              <div className="pt-6 sm:pt-12">
                <h1 className="max-w-md font-display text-4xl font-semibold leading-tight sm:text-5xl">What do you feel like eating?</h1>
                <p className="mt-3 max-w-md text-muted">I only show food that fits your diet and allergies, and I never order until you say yes.</p>
                <ul className="mt-8 flex flex-wrap gap-2">
                  {IDEAS.map((idea) => <li key={idea}><button onClick={() => say(idea)} className="rounded-full border border-ink/25 bg-card px-4 py-2 text-left hover:border-ink">{idea}</button></li>)}
                </ul>
                {profile.untrackedAllergens.length > 0 && <p className="mt-6 max-w-md text-chili">We have no data on {profile.untrackedAllergens.join(", ")}, so we can’t call any dish safe for you. Genie won’t be able to order.</p>}
              </div>
            ) : (
              <div className="max-w-2xl space-y-6" aria-live="polite" aria-busy={working}>
                {messages.map((m, i) => <Message key={m.id} message={m} active={i === messages.length - 1 && status === "ready"} onSay={say} />)}
                {status === "submitted" && <p className="animate-pulse text-muted">Genie is thinking…</p>}
              </div>
            )}
            {error && <p role="alert" className="mt-4 max-w-2xl rounded-xl border border-bad/40 bg-card px-4 py-3 text-bad">{readError(error)}</p>}
            <div ref={end} className="h-6" />
          </div>

          <div className="pb-4">
            <button onClick={() => setCartOpen(!cartOpen)} aria-expanded={cartOpen} className="mb-2 flex w-full justify-between rounded-xl bg-ink px-4 py-2.5 font-medium text-paper lg:hidden">
              <span>{count === 0 ? "Your cart is empty" : `${count} in your cart`}{moving && " · order on its way"}</span>
              <span className="tabular-nums">{cart && count > 0 ? rupees(cart.total) : ""} {cartOpen ? "▾" : "▴"}</span>
            </button>
            {cartOpen && <div className="mb-3 max-h-[50dvh] overflow-y-auto lg:hidden"><CartPanel cart={cart} order={order} refresh={refresh} /></div>}
            <form onSubmit={(e) => { e.preventDefault(); say(input); }} className="flex items-end gap-2 rounded-2xl border-2 border-ink bg-card p-2 has-[textarea:focus-visible]:outline-3 has-[textarea:focus-visible]:outline-offset-2 has-[textarea:focus-visible]:outline-marigold">
              <label htmlFor="say" className="sr-only">Message to Genie</label>
              <textarea id="say" rows={1} maxLength={1000} value={input} onChange={(e) => setInput(e.target.value)} placeholder="Tell Genie what you’d like"
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(input); } }}
                className="field-sizing-content max-h-32 min-h-10 flex-1 resize-none bg-transparent px-2 py-2 outline-none! placeholder:text-muted" />
              {working ? (
                <button type="button" onClick={() => stop()} className="rounded-xl border border-ink/25 px-4 py-2 font-medium hover:border-ink">Stop</button>
              ) : (
                <button type="submit" disabled={!input.trim()} className="rounded-xl bg-chili px-4 py-2 font-medium text-white hover:bg-chili-dark disabled:opacity-40">Send</button>
              )}
            </form>
          </div>
        </main>
        <aside className="hidden overflow-y-auto py-6 lg:block"><CartPanel cart={cart} order={order} refresh={refresh} /></aside>
      </div>
    </div>
  );
}
