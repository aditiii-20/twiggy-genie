"use client";

import { useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import { DishPhoto, GenieArt, Logo } from "./Art";
import { Field, field, FoodFields } from "./FoodFields";

const TABS = [["demo", "Try it now"], ["register", "Create account"], ["login", "Log in"]] as const;
type Tab = (typeof TABS)[number][0];

const CRAVINGS: [pun: string, dish: string][] = [
  ["Dosa make my day", "Masala Dosa"],
  ["Give in to paneer pressure", "Paneer Butter Masala"],
  ["Chaat with me", "Pani Puri"],
  ["Biryani and chill", "Veg Dum Biryani"],
  ["Idli waiting for you", "Idli Sambar"],
  ["Wok this way", "Veg Hakka Noodles"],
  ["That’s how I roll", "Chicken Kathi Roll"],
  ["Lettuce be healthy", "Paneer Tikka Salad"],
  ["Something’s fishy", "Fish Fry"],
  ["Gulab at first bite", "Gulab Jamun"],
];

const STEPS = [
  ["Make a wish", "Type it or say it, in English, Hindi or Hinglish. “Kuch teekha, 300 ke andar” works."],
  ["Check the bill", "You see the dish, the total and the delivery time first. Change your mind as often as you like."],
  ["Say yes", "Only a clear yes places the order. Then watch it travel from the kitchen to your door."],
] as const;

export function Welcome() {
  const [tab, setTab] = useState<Tab>("demo");
  const [wish, setWish] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const start = useRef<HTMLDivElement>(null);

  function show(next: Tab) {
    setTab(next);
    setError(null);
    void start.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "");
    const food = { city: text("city"), diet: text("diet"), allergens: form.getAll("allergens"), budget: text("budget") ? Number(text("budget")) : null };
    const login = { email: text("email"), password: text("password") };
    setBusy(true);
    setError(null);
    try {
      await api("POST", `/api/auth/${tab}`, tab === "demo" ? food : tab === "login" ? login : { ...food, ...login, address: text("address") });
      try {
        if (wish) sessionStorage.setItem("genie:wish", `I’d like ${wish}`);
      } catch {}
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main>
      <div className="rounded-b-[2.5rem] bg-flame text-white">
        <div className="mx-auto max-w-6xl px-5 pb-12 pt-5 sm:px-8">
          <div className="flex items-center justify-between gap-4">
            <Logo />
            <button onClick={() => show("login")} className="rounded-xl bg-ink px-5 py-2.5 font-semibold hover:bg-ink/85">Log in</button>
          </div>
          <div className="mt-8 grid items-center gap-10 lg:grid-cols-[1.15fr_1fr] lg:gap-14">
            <div>
              <h1 className="font-display text-6xl font-extrabold leading-[0.95] tracking-tight sm:text-7xl">Your wish is my korma.</h1>
              <p className="mt-4 max-w-lg text-xl font-bold leading-snug">Tell Genie what you’re craving. It searches 120 restaurants in six cities, skips what you can’t eat, and orders only when you say yes.</p>
              <div className="mt-6 flex items-end gap-2 sm:gap-5">
                <GenieArt className="w-40 shrink-0 sm:w-60" />
                <figure className="mb-6 space-y-2 font-medium text-ink sm:mb-14" aria-label="An example conversation">
                  <p className="ml-auto w-fit rounded-2xl rounded-br-sm bg-marigold px-4 py-2">Something spicy, no peanuts</p>
                  <p className="w-fit rounded-2xl rounded-bl-sm bg-white px-4 py-2">Mysore Masala Dosa, ₹272, in 18 minutes. Shall I order it?</p>
                  <p className="ml-auto w-fit rounded-2xl rounded-br-sm bg-marigold px-4 py-2">Make it two</p>
                </figure>
              </div>
            </div>

            <div ref={start} className="rounded-3xl bg-card p-6 text-ink shadow-plate sm:p-8">
              <div role="group" aria-label="How to start" className="flex gap-1 rounded-2xl bg-cream p-1">
                {TABS.map(([id, label]) => (
                  <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); setError(null); }} className={`flex-auto whitespace-nowrap rounded-xl px-2 py-2 text-sm font-semibold sm:text-base ${tab === id ? "bg-white shadow-sm" : "text-muted hover:text-ink"}`}>{label}</button>
                ))}
              </div>
              <form key={tab} onSubmit={submit} className="mt-5 space-y-4">
                {wish && (
                  <p className="flex items-center gap-3 rounded-2xl bg-cream px-3 py-2 font-medium"><DishPhoto name={wish} className="size-10 shrink-0 rounded-full" /><span className="flex-1">Craving {wish}</span><button type="button" onClick={() => setWish(null)} className="text-sm font-semibold text-chili-dark underline underline-offset-4">Clear</button></p>
                )}
                {tab !== "login" && <p className="text-muted">{tab === "demo" && "No sign-up. "}This is a demo: no real food, no payment.</p>}
                {tab !== "demo" && (
                  <>
                    <Field label="Email"><input name="email" type="email" required autoComplete="email" className={field} /></Field>
                    <Field label="Password" hint={tab === "register" ? "(10 characters or more)" : undefined}><input name="password" type="password" required minLength={tab === "register" ? 10 : 1} maxLength={200} autoComplete={tab === "register" ? "new-password" : "current-password"} className={field} /></Field>
                  </>
                )}
                {tab === "register" && <Field label="Delivery address"><input name="address" required minLength={5} maxLength={300} autoComplete="street-address" className={field} /></Field>}
                {tab !== "login" && <FoodFields />}
                {error && <p role="alert" className="font-medium text-bad">{error}</p>}
                <button disabled={busy} className="w-full rounded-xl bg-chili px-6 py-3 text-lg font-bold text-white hover:bg-chili-dark disabled:opacity-60">{busy ? "One moment…" : tab === "demo" ? "Start chatting" : tab === "register" ? "Create account" : "Log in"}</button>
              </form>
            </div>
          </div>
        </div>
      </div>

      <section aria-labelledby="cravings" className="mx-auto max-w-6xl px-5 pt-14 sm:px-8">
        <h2 id="cravings" className="font-display text-4xl font-extrabold leading-tight">What’s your stomach saying?</h2>
        <p className="text-lg text-muted">Pick one and Genie will have it on the tip of its tongue. What’s on the menu depends on your city.</p>
        <ul className="mt-7 grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 lg:grid-cols-5">
          {CRAVINGS.map(([pun, dish]) => (
            <li key={dish}>
              <button onClick={() => { setWish(dish); show(tab === "login" ? "login" : tab); }} aria-label={`${dish}: ${pun}`} className="group w-full rounded-3xl p-2 text-center">
                <DishPhoto name={dish} className="mx-auto size-36 rounded-full shadow-plate transition-transform group-hover:scale-105" />
                <span className="mt-2 block font-display text-lg font-bold leading-tight">{pun}</span>
                <span className="text-sm text-muted">{dish}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how" className="mx-auto max-w-6xl px-5 pt-16 sm:px-8">
        <h2 id="how" className="font-display text-4xl font-extrabold leading-tight">Three wishes? You only need one.</h2>
        <ol className="mt-6 grid gap-8 md:grid-cols-3">
          {STEPS.map(([title, text], i) => (
            <li key={title}><p className="font-display text-2xl font-bold"><span className="text-chili">{i + 1}.</span> {title}</p><p className="mt-1 text-muted">{text}</p></li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="safe" className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
        <div className="grid gap-6 rounded-3xl bg-cream p-7 sm:p-10 md:grid-cols-[1fr_1.3fr] md:items-center">
          <h2 id="safe" className="font-display text-4xl font-extrabold leading-tight">No nuts, no ifs, no buts.</h2>
          <p className="text-lg">The server checks your diet and allergies on every search and again before every order. If you have an allergy and a restaurant hasn’t told us what’s in a dish, we leave it out.</p>
        </div>
      </section>

      <footer className="bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-8 sm:px-8">
          <Logo />
          <p className="max-w-md text-white/80">Also takes orders from Claude, Cursor and any other MCP app. A project for India AI Open 2026: no real restaurants, food or payments. <a href="/credits" className="underline underline-offset-4">Photo credits</a></p>
        </div>
      </footer>
    </main>
  );
}
