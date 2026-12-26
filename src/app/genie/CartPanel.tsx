"use client";

import { useState } from "react";
import { DishPhoto, Scooter } from "./Art";
import { api, rupees, type Cart, type Order } from "./api";
import { useMinutesLeft } from "./useTracking";

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
/** The plain words come first. The joke is extra. */
const QUIP: Record<string, string> = { PLACED: "Wish received.", ACCEPTED: "The chef is on the case.", PREPARING: "It’s tadka time.", OUT_FOR_DELIVERY: "Hot wheels, hotter meals.", DELIVERED: "Go on, dig in.", CANCELLED: "No hard fillings." };
const SAY: Record<string, string> = { PLACED: "Order placed", ACCEPTED: "Restaurant accepted", PREPARING: "Being cooked", OUT_FOR_DELIVERY: "On its way", DELIVERED: "Delivered", CANCELLED: "Cancelled" };

function Tracker({ order, demo, onCancel, busy }: { order: Order; demo: boolean; onCancel: () => void; busy: boolean }) {
  const minutesLeft = useMinutesLeft(order.arrivesAt);
  const progress = `${(STEPS.indexOf(order.status) / (STEPS.length - 1)) * 100}%`;
  return (
    <section aria-label="Your latest order" className="rounded-2xl bg-card p-5 shadow-plate">
      <p className="text-sm text-muted">{order.restaurant.name}</p>
      <p aria-live="polite" className="font-display text-2xl font-bold leading-tight">{SAY[order.status]}</p>
      <p className="text-sm font-medium">{QUIP[order.status]}</p>
      {order.status !== "CANCELLED" && (
        <div aria-hidden className="relative mr-10 mt-12">
          <Scooter className="absolute bottom-1.5 w-10 transition-[left] duration-1000" style={{ left: progress }} />
          <div className="h-1.5 rounded-full bg-line"><div className="h-full rounded-full bg-ok transition-[width] duration-1000" style={{ width: progress }} /></div>
        </div>
      )}
      <p className="mt-3 text-sm text-muted">
        {order.lines.map((l) => `${l.quantity} × ${l.name}`).join(", ")} for {rupees(order.total)}
        {minutesLeft > 0 && `. About ${minutesLeft} min left.`}
        {demo && minutesLeft > 0 && " Demo orders move 6 times faster."}
      </p>
      {order.canCancel && <button disabled={busy} onClick={onCancel} className="mt-3 text-sm font-semibold text-chili underline underline-offset-4 disabled:opacity-50">Cancel this order</button>}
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
      <div className="slip">
      <section aria-label="Your cart" className="ticket rounded-t-2xl bg-card p-5">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="font-display text-2xl font-bold leading-tight">Your cart</h2>
          {!empty && <button disabled={busy} onClick={() => act("DELETE", "/api/cart")} className="text-sm font-semibold text-chili underline underline-offset-4 disabled:opacity-50">Empty it</button>}
        </div>
        {empty ? (
          <p className="mt-1 text-muted">It’s all plate and no food. Tell Genie what you feel like.</p>
        ) : (
          <>
            <p className="text-sm text-muted">{cart.restaurant?.name}</p>
            <ul className="mt-3 space-y-3">
              {cart.items.map((i) => (
                <li key={i.dishId} className="settle flex items-center gap-3">
                  <DishPhoto name={i.name} className="size-12 shrink-0 rounded-xl" />
                  <span className="min-w-0 flex-1 font-medium leading-tight">{i.name}<br /><span className="text-sm font-normal tabular-nums text-muted">{rupees(i.unitPrice * i.quantity)}</span></span>
                  <span className="flex shrink-0 items-center rounded-xl border border-ok font-bold text-ok">
                    <button aria-label={i.quantity === 1 ? `Remove ${i.name}` : `One less ${i.name}`} disabled={busy} onClick={() => act("PUT", `/api/cart/items/${i.dishId}`, { quantity: i.quantity - 1 })} className="h-9 w-8 disabled:opacity-50">−</button>
                    <span className="min-w-5 text-center tabular-nums">{i.quantity}</span>
                    <button aria-label={`One more ${i.name}`} disabled={busy || i.quantity >= 50} onClick={() => act("PUT", `/api/cart/items/${i.dishId}`, { quantity: i.quantity + 1 })} className="h-9 w-8 disabled:opacity-50">+</button>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-4 flex justify-between border-t border-dashed border-muted/50 pt-3 text-lg font-semibold"><span>Total</span><span className="tabular-nums">{rupees(cart.total)}</span></p>
            {cart.overBudget && <p className="mt-1 text-sm font-medium text-bad">More than your usual budget</p>}
            {cart.problem && <p className="mt-2 text-sm font-medium text-bad">{cart.problem.message}</p>}
          </>
        )}
        {error && <p role="alert" className="mt-2 text-sm font-medium text-bad">{error}</p>}
      </section>
      </div>
      {order && <Tracker order={order} demo={demo} busy={busy} onCancel={() => act("POST", `/api/orders/${order.orderId}/cancel`)} />}
    </div>
  );
}
