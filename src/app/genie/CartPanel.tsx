"use client";

import { useState } from "react";
import { api, rupees, type Cart, type Order } from "./api";
import { useMinutesLeft } from "./useTracking";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const SAY: Record<string, string> = { PLACED: "Order placed", ACCEPTED: "Restaurant accepted", PREPARING: "Being cooked", OUT_FOR_DELIVERY: "On its way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };

function Tracker({ order, demo, onCancel, busy }: { order: Order; demo: boolean; onCancel: () => void; busy: boolean }) {
  const minutesLeft = useMinutesLeft(order.arrivesAt);
  const at = STEPS.indexOf(order.status);
  return (
    <section aria-label="Your latest order" className="rounded-2xl border border-line bg-card p-5">
      <p className="text-sm text-muted">{order.restaurant.name}</p>
      <p aria-live="polite" className="font-display text-xl font-semibold">{SAY[order.status]}</p>
      {order.status !== "CANCELLED" && (
        <div aria-hidden className="mt-3 flex gap-1">{STEPS.map((s, i) => <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= at ? "bg-ok" : "bg-line"}`} />)}</div>
      )}
      <p className="mt-3 text-sm text-muted">
        {order.lines.map((l) => `${l.quantity} × ${l.name}`).join(", ")} for {rupees(order.total)}
        {minutesLeft > 0 && `. About ${minutesLeft} min left.`}
        {demo && minutesLeft > 0 && " Demo orders move 6 times faster."}
      </p>
      {order.canCancel && <button disabled={busy} onClick={onCancel} className="mt-3 text-sm font-medium text-chili underline underline-offset-4 disabled:opacity-50">Cancel this order</button>}
    </section>
  );
}

export function CartPanel({ cart, order, demo, refresh }: { cart: Cart | null; order: Order | null; demo: boolean; refresh: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function act(method: string, path: string, body?: unknown) {
    setBusy(true);
    setError(null);
    try {
      await api(method, path, body);
    } catch (e) {
      setError((e as Error).message);
    }
    await refresh();
    setBusy(false);
  }
  const empty = !cart || cart.items.length === 0;
  return (
    <div className="space-y-4">
      <section aria-label="Your cart" className="ticket rounded-t-2xl bg-ink p-5 text-paper">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-xl font-semibold">Your cart</h2>
          {!empty && <button disabled={busy} onClick={() => act("DELETE", "/api/cart")} className="text-sm text-paper/75 underline underline-offset-4 hover:text-paper disabled:opacity-50">Empty it</button>}
        </div>
        {empty ? (
          <p className="mt-2 text-paper/75">Nothing here yet. Tell Genie what you feel like.</p>
        ) : (
          <>
            <p className="text-sm text-paper/75">{cart.restaurant?.name}</p>
            <ul className="mt-3 space-y-3">
              {cart.items.map((i) => (
                <li key={i.dishId} className="settle flex items-center justify-between gap-3">
                  <span className="min-w-0">{i.name}<br /><span className="text-sm tabular-nums text-paper/75">{rupees(i.unitPrice * i.quantity)}</span></span>
                  <span className="flex shrink-0 items-center rounded-full border border-paper/30">
                    <button aria-label={i.quantity === 1 ? `Remove ${i.name}` : `One less ${i.name}`} disabled={busy} onClick={() => act("PUT", `/api/cart/items/${i.dishId}`, { quantity: i.quantity - 1 })} className="size-9 disabled:opacity-50">−</button>
                    <span className="min-w-5 text-center tabular-nums">{i.quantity}</span>
                    <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => act("PUT", `/api/cart/items/${i.dishId}`, { quantity: i.quantity + 1 })} className="size-9 disabled:opacity-50">+</button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex justify-between border-t border-dashed border-paper/30 pt-3 text-lg font-semibold"><span>Total</span><span className="tabular-nums">{rupees(cart.total)}</span></p>
            {cart.overBudget && <p className="mt-1 text-sm text-marigold">More than your usual budget</p>}
            {cart.problem && <p className="mt-2 text-sm text-marigold">{cart.problem.message}</p>}
          </>
        )}
        {error && <p role="alert" className="mt-2 text-sm text-marigold">{error}</p>}
      </section>
      {order && <Tracker order={order} demo={demo} busy={busy} onCancel={() => act("POST", `/api/orders/${order.orderId}/cancel`)} />}
    </div>
  );
}
