"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DishPhoto, GenieArt, Logo } from "./Art";
import { api, describeError, rupees, type Cart, type Order, type Profile } from "./api";
import { CartPanel } from "./CartPanel";
import { Preview, SecondYes, type PreviewData } from "./Preview";
import { RichText } from "./RichText";
import { Restaurants, type Found } from "./Restaurants";
import { Settings } from "./Settings";
import { TraceStep } from "./Trace";
import { useTracking, type News } from "./useTracking";
import { LANGUAGES, speak, stopSpeaking, useVoice, type Language } from "./useVoice";

const DIET: Record<string, string> = { veg: "Vegetarian", jain: "Jain", eggetarian: "Eats eggs, no meat", nonveg: "Eats everything" };
const IDEAS: [title: string, wish: string][] = [
  ["Some like it hot", "Something spicy under ₹300, within 30 minutes"],
  ["Table for chew", "A light dinner for two"],
  ["Meetha at first sight", "Kuch meetha chahiye, 200 ke andar"],
  ["Surprise my fries", "What’s good near me right now?"],
];
const USUAL: [string, string] = ["Déjà food", "My usual, please"];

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
    return <div className="settle ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-chili px-4 py-2.5 text-white">{message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}</div>;
  }
  const tools = message.parts.filter(isTool);
  const lastPreview = tools.findLast((t) => t.toolName === "preview_order" && t.state === "output-available" && !(t.output as { error?: unknown }).error);
  const search = lastPreview ? undefined : tools.findLast((t) => t.toolName === "search_restaurants" && t.state === "output-available" && ((t.output as Found).restaurants?.length ?? 0) > 0);
  const askedAgain = tools.findLast((t) => t.toolName === "place_order" && t.state === "output-available" && (t.output as { error?: { code: string } }).error?.code === "HIGH_VALUE_NOT_CONFIRMED");
  return (
    <div className="flex gap-3">
      <GenieArt className="hidden size-10 shrink-0 rounded-full bg-cream p-1 sm:block" />
      <div className="min-w-0 flex-1 space-y-2">
      {tools.length > 0 && <div className="border-l-2 border-line pl-3">{tools.map((t) => <TraceStep key={t.toolCallId} part={t} />)}</div>}
      {lastPreview?.state === "output-available" && <Preview data={lastPreview.output as PreviewData} active={active && !askedAgain} onSay={onSay} />}
      {message.parts.map((p, i) => (p.type === "text" && p.text.trim() ? <RichText key={i} text={p.text} /> : null))}
      {search?.state === "output-available" && <Restaurants data={search.output as Found} active={active} onSay={onSay} />}
      {active && askedAgain?.state === "output-available" && <SecondYes total={(askedAgain.output as { error: { details: { total: number } } }).error.details.total} onSay={onSay} />}
      </div>
    </div>
  );
}

/** Shown between messages. These never go to the model: they come from the server and are only for the person. */
interface Note extends News {
  after: string | null;
}
const Notes = ({ notes }: { notes: Note[] }) =>
  notes.map((n) => (
    <p key={n.key} className="settle flex items-center gap-2 font-medium text-ok"><span aria-hidden className="size-2 rounded-full bg-ok" />{n.text}</p>
  ));

export function Genie({ userId, profile: initialProfile, cravings }: { userId: string; profile: Profile; cravings: string[] }) {
  const router = useRouter();
  const [profile, setProfile] = useState(initialProfile);
  const [settings, setSettings] = useState(false);
  const [notes, setNotes] = useState<Note[]>([]);
  const [language, setLanguage] = useState<Language>("en-IN");
  /** The last message was spoken, so the answer will be too. */
  const [spoken, setSpoken] = useState(false);
  const { messages, setMessages, sendMessage, status, error, stop, clearError, regenerate } = useChat({ transport: new DefaultChatTransport({ api: "/api/chat" }) });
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
  const lastId = messages.at(-1)?.id ?? null;
  useTracking(order, setOrder, (news) => setNotes((all) => (all.some((n) => n.key === news.key) ? all : [...all, { ...news, after: lastId }])));

  // A reload keeps the conversation, in this tab only.
  useEffect(() => {
    try {
      const old = sessionStorage.getItem(saved);
      if (old) setMessages(JSON.parse(old) as UIMessage[]);
    } catch {}
  }, [saved, setMessages]);
  // A dish picked on the front page waits in the message box. Nothing is sent until the person sends it.
  useEffect(() => {
    const wish = sessionStorage.getItem("genie:wish");
    if (wish === null) return;
    sessionStorage.removeItem("genie:wish");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- only the browser knows it, so it can't be the first state
    setInput(wish);
  }, []);
  useEffect(() => {
    if (status !== "ready" || messages.length === 0) return;
    try {
      sessionStorage.setItem(saved, JSON.stringify(messages.slice(-40)));
    } catch {}
  }, [messages, status, saved]);

  useEffect(() => {
    if (messages.length > 0) void end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages, status, notes]);

  const answer = messages.at(-1)?.role === "assistant" ? messages.at(-1)!.parts.map((p) => (p.type === "text" ? p.text : "")).join(" ") : "";
  useEffect(() => {
    if (spoken && status === "ready" && answer) speak(answer);
    // Once, when the answer is complete.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  function say(text: string, byVoice = false) {
    if (!text.trim() || working) return;
    clearError();
    stopSpeaking();
    setSpoken(byVoice);
    setCartOpen(false); // on a small screen it covers the answer
    void sendMessage({ text: text.trim() });
    setInput("");
  }
  // What Genie finished before it failed stays done: asking the same thing again could add a dish twice.
  const unfinished = messages.at(-1)?.role === "assistant" ? messages.at(-1)!.parts.filter(isTool).filter((t) => t.state === "output-available") : [];
  const placed = unfinished.some((t) => t.toolName === "place_order" && (t.output as { status?: string }).status === "PLACED");
  function tryAgain() {
    if (unfinished.length > 0) return say("Please go on");
    clearError();
    void regenerate();
  }
  const voice = useVoice((sentence) => say(sentence, true));
  async function leave() {
    sessionStorage.removeItem(saved);
    await api("POST", "/api/auth/logout").catch(() => {});
    window.location.reload();
  }

  const count = cart?.items.reduce((n, i) => n + i.quantity, 0) ?? 0;
  return (
    <div className="flex h-dvh flex-col">
      <header className="z-10 shadow-plate">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
        <Logo />
        <div className="flex items-center gap-4 text-sm">
          <p className="hidden rounded-full bg-cream px-4 py-1.5 sm:block">
            <span className="font-semibold">{profile.city}</span> · {DIET[profile.diet]}{profile.allergens.length > 0 && `, no ${profile.allergens.join(", ").replaceAll("_", " ")}`}
          </p>
          <button onClick={() => setSettings(true)} className="font-semibold hover:text-chili">Profile</button>
          <button onClick={leave} className="font-semibold hover:text-chili">{profile.email ? "Log out" : "Leave demo"}</button>
        </div>
        </div>
      </header>

      <div className="mx-auto grid min-h-0 w-full max-w-6xl flex-1 gap-8 px-4 sm:px-6 lg:grid-cols-[1fr_21rem]">
        <main className="flex min-h-0 min-w-0 flex-col">
          <div className="relative min-h-0 flex-1 overflow-y-auto py-6 pr-1">
            {messages.length === 0 ? (
              <div>
                <div className="flex items-center gap-4 overflow-hidden rounded-3xl bg-flame pl-6 pr-4 pt-5 text-white sm:pl-9">
                  <div className="flex-1 pb-6">
                    <h1 className="font-display text-4xl font-extrabold leading-none sm:text-5xl">Your wish is my korma.</h1>
                    <p className="mt-2 max-w-sm text-xl font-bold leading-snug">Name a craving. I’ll cook up a plan.</p>
                  </div>
                  <GenieArt className="-mb-3 w-28 shrink-0 sm:w-40" />
                </div>
                {cravings.length > 0 ? (
                  <section aria-labelledby="cravings" className="mt-7">
                    <h2 id="cravings" className="font-display text-2xl font-bold leading-tight">Give in to paneer pressure</h2>
                    <p className="text-muted">Open now in {profile.city}, and fine for your diet and allergies.</p>
                    <ul className="shelf -mx-1 mt-4 gap-2 pb-2">
                      {cravings.map((dish) => (
                        <li key={dish} className="shrink-0">
                          <button onClick={() => say(`I’d like ${dish}`)} className="group w-24 rounded-2xl p-1 text-center text-sm font-semibold leading-tight">
                            <DishPhoto name={dish} className="mx-auto mb-1.5 size-20 rounded-full transition-transform group-hover:scale-110" />{dish}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : (
                  profile.untrackedAllergens.length === 0 && <p className="mt-7 max-w-md text-lg">The tandoors are snoozing: nothing that fits your diet is open in {profile.city} right now.</p>
                )}
                {profile.untrackedAllergens.length > 0 && <p className="mt-7 max-w-md font-medium text-bad">We have no data on {profile.untrackedAllergens.join(", ")}, so we can’t call any dish safe for you. Genie won’t be able to order.</p>}
                <ul className="mt-6 grid gap-3 sm:grid-cols-2">
                  {[...(order ? [USUAL] : []), ...IDEAS].map(([title, wish]) => (
                    <li key={wish}><button onClick={() => say(wish)} className="h-full w-full rounded-2xl border border-line px-4 py-3 text-left hover:border-chili hover:bg-cream"><span className="block font-display text-lg font-bold leading-tight">{title}</span><span className="text-muted">{wish}</span></button></li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="max-w-2xl space-y-6" aria-live="polite" aria-busy={working}>
                {messages.map((m, i) => (
                  <Fragment key={m.id}>
                    <Message message={m} active={i === messages.length - 1 && status === "ready"} onSay={say} />
                    <Notes notes={notes.filter((n) => n.after === m.id)} />
                  </Fragment>
                ))}
                {status === "submitted" && <p className="animate-pulse text-muted">Genie is stirring the pot…</p>}
              </div>
            )}
            {messages.length === 0 && <div className="mt-8"><Notes notes={notes} /></div>}
            {error && (
              <div className={`mt-4 flex max-w-2xl flex-wrap items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 ${placed ? "border-ok/40 text-ok" : "border-bad/40 text-bad"}`}>
                <p role="alert" className="min-w-0 flex-1 basis-60">{readError(error)}</p>
                {!placed && <button type="button" onClick={tryAgain} className="rounded-xl border border-ink/25 px-4 py-2 font-semibold text-ink hover:border-ink">Try again</button>}
              </div>
            )}
            <div ref={end} className="h-6" />
          </div>

          <div className="pb-4">
            <button onClick={() => setCartOpen(!cartOpen)} aria-expanded={cartOpen} className="mb-2 flex w-full justify-between rounded-xl bg-ok px-4 py-2.5 font-semibold text-white lg:hidden">
              <span>{count === 0 ? "Your cart is running on empty" : `${count} in your cart`}{moving && " · order on its way"}</span>
              <span className="tabular-nums">{cart && count > 0 ? rupees(cart.total) : ""} {cartOpen ? "▾" : "▴"}</span>
            </button>
            {cartOpen && <div className="mb-3 max-h-[50dvh] overflow-y-auto lg:hidden"><CartPanel cart={cart} order={order} demo={profile.email === null} refresh={refresh} /></div>}
            {voice.problem && <p role="alert" className="mb-2 text-sm font-medium text-bad">{voice.problem}</p>}
            <form onSubmit={(e) => { e.preventDefault(); say(input); }} className="flex flex-wrap items-end justify-end gap-2 rounded-2xl border border-line bg-card p-2 shadow-plate sm:flex-nowrap has-[textarea:focus-visible]:border-chili has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-chili">
              <label htmlFor="say" className="sr-only">Message to Genie</label>
              <textarea id="say" rows={1} maxLength={1000} value={voice.listening ? voice.heard : input} readOnly={voice.listening} onChange={(e) => setInput(e.target.value)} placeholder={voice.listening ? "Listening…" : "Make a wish: something spicy under ₹300?"}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); say(input); } }}
                className="field-sizing-content max-h-32 min-h-10 basis-full resize-none sm:basis-0 sm:grow bg-transparent px-2 py-2 outline-none! placeholder:text-muted" />
              {voice.supported && !working && (
                <>
                  <button type="button" onClick={() => (voice.listening ? voice.finish() : voice.listen(language))} aria-pressed={voice.listening} aria-label={voice.listening ? "Stop listening" : "Speak to Genie"}
                    className={`grid size-10 shrink-0 place-items-center rounded-xl border ${voice.listening ? "animate-pulse border-chili bg-chili text-white" : "border-ink/25 hover:border-ink"}`}>
                    <svg aria-hidden viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="9" y="3" width="6" height="11" rx="3" fill={voice.listening ? "currentColor" : "none"} /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
                  </button>
                  <label className="sr-only" htmlFor="language">Language you speak</label>
                  <select id="language" value={language} onChange={(e) => setLanguage(e.target.value as Language)} className="h-10 shrink-0 rounded-xl border border-ink/25 bg-card px-1.5 text-sm hover:border-ink">
                    {LANGUAGES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                  </select>
                </>
              )}
              {working ? (
                <button type="button" onClick={() => stop()} className="rounded-xl border border-ink/25 px-4 py-2 font-medium hover:border-ink">Stop</button>
              ) : (
                <button type="submit" disabled={!input.trim()} className="rounded-xl bg-chili px-4 py-2 font-medium text-white hover:bg-chili-dark disabled:opacity-40">Send</button>
              )}
            </form>
          </div>
        </main>
        <aside className="relative -mx-4 hidden overflow-y-auto px-4 py-6 lg:block"><CartPanel cart={cart} order={order} demo={profile.email === null} refresh={refresh} /></aside>
      </div>
      {settings && <Settings profile={profile} onClose={() => setSettings(false)} onSaved={(next) => { setProfile(next); void refresh(); router.refresh(); }} />}
    </div>
  );
}
