"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { api } from "./api";

const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const DIETS = [["veg", "Vegetarian"], ["jain", "Jain"], ["eggetarian", "Vegetarian, plus eggs"], ["nonveg", "I eat everything"]] as const;
const ALLERGENS = [["peanut", "Peanut"], ["tree_nut", "Tree nuts"], ["dairy", "Dairy"], ["gluten", "Gluten"], ["egg", "Egg"], ["soy", "Soy"], ["shellfish", "Shellfish"]] as const;
const TABS = [["demo", "Try it now"], ["register", "Create account"], ["login", "Log in"]] as const;
type Tab = (typeof TABS)[number][0];

const field = "mt-1 block w-full rounded-lg border border-ink/25 bg-white px-3 py-2.5 hover:border-ink";
const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block font-medium">{label}{hint && <span className="font-normal text-muted"> {hint}</span>}{children}</label>
);

function FoodFields() {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="City"><select name="city" className={field}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Diet"><select name="diet" className={field}>{DIETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></Field>
      </div>
      <fieldset>
        <legend className="font-medium">Allergies</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {ALLERGENS.map(([value, label]) => (
            <label key={value} className="cursor-pointer rounded-full border border-ink/25 bg-white px-3 py-1.5 has-checked:border-chili has-checked:bg-chili has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-marigold">
              <input type="checkbox" name="allergens" value={value} className="sr-only" />{label}
            </label>
          ))}
        </div>
      </fieldset>
      <Field label="Usual budget" hint="(₹, optional)"><input name="budget" type="number" min={1} max={1000000} step={1} inputMode="numeric" placeholder="500" className={field} /></Field>
    </>
  );
}

export function Welcome() {
  const [tab, setTab] = useState<Tab>("demo");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      window.location.reload();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-12 px-5 py-10 sm:px-8 lg:min-h-dvh lg:grid-cols-[1.1fr_1fr] lg:items-center lg:gap-20">
      <div>
        <p className="font-display text-2xl font-bold">Twiggy <span className="text-chili">Genie</span></p>
        <h1 className="mt-8 font-display text-5xl font-semibold leading-[1.05] sm:text-6xl">Say what you’re craving. Say yes. Eat.</h1>
        <p className="mt-5 max-w-md text-lg text-muted">Genie searches 120 restaurants in six cities, leaves out anything your diet or allergies rule out, and never orders until you’ve seen the total and said yes.</p>
        <figure className="mt-8 max-w-md space-y-3" aria-label="An example conversation">
          <p className="ml-auto w-fit rounded-2xl rounded-br-sm bg-marigold/35 px-4 py-2.5">Something spicy under ₹300. No peanuts, I’m vegetarian.</p>
          <p className="w-fit">Mysore Masala Dosa, ₹272, in about 18 minutes. Shall I place this order?</p>
          <p className="ml-auto w-fit rounded-2xl rounded-br-sm bg-marigold/35 px-4 py-2.5">Make it two</p>
        </figure>
      </div>

      <div className="rounded-3xl border-2 border-ink bg-card p-6 sm:p-8">
        <div role="group" aria-label="How to start" className="flex gap-5 border-b border-line">
          {TABS.map(([id, label]) => (
            <button key={id} aria-pressed={tab === id} onClick={() => { setTab(id); setError(null); }} className={`-mb-px border-b-3 pb-2.5 font-medium ${tab === id ? "border-chili" : "border-transparent text-muted hover:text-ink"}`}>{label}</button>
          ))}
        </div>
        <form key={tab} onSubmit={submit} className="mt-6 space-y-4">
          {tab === "demo" && <p className="text-muted">No sign-up. This is a demo: no real food, no payment.</p>}
          {tab !== "demo" && (
            <>
              <Field label="Email"><input name="email" type="email" required autoComplete="email" className={field} /></Field>
              <Field label="Password" hint={tab === "register" ? "(10 characters or more)" : undefined}><input name="password" type="password" required minLength={tab === "register" ? 10 : 1} maxLength={200} autoComplete={tab === "register" ? "new-password" : "current-password"} className={field} /></Field>
            </>
          )}
          {tab === "register" && <Field label="Delivery address"><input name="address" required minLength={5} maxLength={300} autoComplete="street-address" className={field} /></Field>}
          {tab !== "login" && <FoodFields />}
          {error && <p role="alert" className="font-medium text-bad">{error}</p>}
          <button disabled={busy} className="w-full rounded-full bg-chili px-6 py-3 text-lg font-medium text-white hover:bg-chili-dark disabled:opacity-60">{busy ? "One moment…" : tab === "demo" ? "Start chatting" : tab === "register" ? "Create account" : "Log in"}</button>
        </form>
      </div>
    </main>
  );
}
