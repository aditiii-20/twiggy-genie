"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, type Profile } from "./api";
import { Field, field, FoodFields, KNOWN_ALLERGENS } from "./FoodFields";

function EditProfile({ profile, onSaved }: { profile: Profile; onSaved: (profile: Profile) => void }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // Allergies we don't track can't be ticked here, and must never be dropped by saving something else.
  const others = profile.allergens.filter((a) => !KNOWN_ALLERGENS.includes(a));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const budget = String(form.get("budget") ?? "");
    const city = String(form.get("city"));
    let address = String(form.get("address"));
    // An address belongs to its city. Food must not go to the old one by mistake.
    if (city !== profile.city && address === profile.address) {
      if (profile.email !== null) return setMessage({ ok: false, text: `Please enter your address in ${city}.` });
      address = `Demo address, ${city}`;
    }
    setBusy(true);
    try {
      const answer = await api<{ profile: Profile }>("PATCH", "/api/me", {
        city,
        address,
        diet: form.get("diet"),
        allergens: [...form.getAll("allergens"), ...others],
        budget: budget ? Number(budget) : null,
      });
      onSaved(answer.profile);
      setMessage({ ok: true, text: "Saved. Genie uses it from your next message." });
    } catch (e) {
      setMessage({ ok: false, text: (e as Error).message });
    }
    setBusy(false);
  }

  return (
    <form onSubmit={save} className="space-y-4">
      <Field label="Delivery address"><input key={profile.address} name="address" required minLength={5} maxLength={300} defaultValue={profile.address ?? ""} autoComplete="street-address" className={field} /></Field>
      <FoodFields profile={profile} />
      {others.length > 0 && <p className="text-sm text-muted">Also kept: {others.join(", ")}. We have no data on it, so we can’t call any dish safe.</p>}
      {message && <p role="status" className={`font-medium ${message.ok ? "text-ok" : "text-bad"}`}>{message.text}</p>}
      <button disabled={busy} className="rounded-xl bg-chili px-6 py-2.5 font-bold text-white hover:bg-chili-dark disabled:opacity-60">Save</button>
    </form>
  );
}

interface Token {
  id: string;
  label: string;
  expiresAt: string;
}

function ConnectAssistant() {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ tokens: Token[] }>("GET", "/api/me/tokens").then((a) => setTokens(a.tokens), (e: Error) => setError(e.message));
  useEffect(() => void load(), []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    try {
      const { token } = await api<{ token: string }>("POST", "/api/me/tokens", { label: new FormData(form).get("label") });
      setFresh(token);
      setError(null);
      form.reset();
    } catch (e) {
      setError((e as Error).message);
    }
    await load();
  }
  async function revoke(id: string) {
    await api("DELETE", `/api/me/tokens/${id}`).catch((e: Error) => setError(e.message));
    setFresh(null); // it may be the key that was just removed
    await load();
  }

  return (
    <section className="mt-8 border-t border-line pt-6">
      <h3 className="font-display text-2xl font-bold leading-tight">Order from another AI assistant</h3>
      <p className="mt-1 text-muted">Create a key for Claude, Cursor or any MCP app. It can shop and order for you. It can’t change this profile.</p>
      <form onSubmit={create} className="mt-3 flex items-end gap-2">
        <div className="flex-1"><Field label="Name"><input name="label" required maxLength={60} placeholder="Claude on my laptop" className={field} /></Field></div>
        <button className="rounded-xl border-2 border-ink px-5 py-2 font-bold hover:bg-ink hover:text-paper">Create key</button>
      </form>
      {fresh && (
        <div className="mt-3 space-y-1 rounded-lg border-2 border-ok bg-white p-3 text-sm">
          <p className="font-medium">Copy this now. It is shown only once.</p>
          <p>Address: <code className="break-all">{window.location.origin}/mcp</code></p>
          <p>Header: <code className="select-all break-all">Authorization: Bearer {fresh}</code></p>
        </div>
      )}
      {error && <p role="alert" className="mt-2 font-medium text-bad">{error}</p>}
      {tokens.length > 0 && (
        <ul className="mt-3 divide-y divide-line">
          {tokens.map((t) => (
            <li key={t.id} className="flex items-baseline justify-between gap-3 py-2">
              <span>{t.label} <span className="text-sm text-muted">until {new Date(t.expiresAt).toLocaleDateString("en-IN")}</span></span>
              <button onClick={() => revoke(t.id)} className="text-sm font-medium text-chili underline underline-offset-4">Remove</button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function Settings({ profile, onSaved, onClose }: { profile: Profile; onSaved: (profile: Profile) => void; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => dialog.current?.showModal(), []);
  return (
    <dialog ref={dialog} onClose={onClose} aria-labelledby="settings-title" className="m-auto max-h-[90dvh] w-[min(36rem,calc(100vw-2rem))] overflow-y-auto rounded-3xl bg-card p-6 text-ink backdrop:bg-ink/60 sm:p-8">
      <div className="mb-5 flex items-baseline justify-between">
        <h2 id="settings-title" className="font-display text-3xl font-bold leading-tight">Your taste profile</h2>
        <button onClick={() => dialog.current?.close()} className="font-medium underline underline-offset-4">Close</button>
      </div>
      <EditProfile profile={profile} onSaved={onSaved} />
      <ConnectAssistant />
    </dialog>
  );
}
