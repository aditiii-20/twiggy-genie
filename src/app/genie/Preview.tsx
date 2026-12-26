import { DishPhoto } from "./Art";
import { rupees } from "./api";

export interface PreviewData {
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
  total: number;
  eta_minutes: number;
  deliver_to: { city: string; address: string | null };
  over_budget: boolean;
  needs_high_value_confirmation: boolean;
}

function Answer({ yes, onSay }: { yes: string; onSay: (text: string) => void }) {
  return (
    <div className="mt-4 flex flex-wrap gap-2">
      <button onClick={() => onSay("Yes, place the order")} className="rounded-xl bg-chili px-5 py-2.5 font-bold text-white hover:bg-chili-dark">{yes}</button>
      <button onClick={() => onSay("Not yet")} className="rounded-xl border border-ink/25 px-5 py-2.5 font-bold hover:border-ink">Not yet</button>
    </div>
  );
}

/** Drawn from the server's own numbers, not from what the model says about them. */
export function Preview({ data, active, onSay }: { data: PreviewData; active: boolean; onSay: (text: string) => void }) {
  return (
    <section aria-label="Order preview" className="settle my-3 max-w-md rounded-2xl bg-card p-5 shadow-plate">
      <h3 className="font-display text-2xl font-bold leading-tight">{active ? "One last look before we cook" : "Order preview"}</h3>
      <ul className="mt-3 space-y-2">
        {data.items.map((i) => (
          <li key={i.dish_id} className="flex items-center gap-3">
            <DishPhoto name={i.name} className="size-14 shrink-0 rounded-xl" />
            <span className="flex-1 font-medium"><span className="tabular-nums">{i.quantity} ×</span> {i.name}</span>
            <span className="tabular-nums">{rupees(i.quantity * i.unit_price)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex justify-between border-t border-dashed border-muted/50 pt-3 text-lg font-bold"><span>Total</span><span className="tabular-nums">{rupees(data.total)}</span></p>
      <p className="mt-1 text-sm text-muted">About {data.eta_minutes} minutes, to {data.deliver_to.address ?? data.deliver_to.city}. A demo: nothing is charged.</p>
      {data.over_budget && <p className="mt-2 text-sm font-medium text-bad">This is more than your usual budget.</p>}
      {active && <Answer yes={`Yes, order for ${rupees(data.total)}`} onSay={onSay} />}
    </section>
  );
}

/** The brief's rule: above ₹2,000, one yes isn't enough. */
export function SecondYes({ total, onSay }: { total: number; onSay: (text: string) => void }) {
  return (
    <section aria-label="Confirm a large order" className="settle my-3 max-w-md rounded-2xl border-2 border-chili bg-card p-5">
      <h3 className="font-display text-2xl font-bold leading-tight">{rupees(total)}? That’s a feast.</h3>
      <p className="mt-1 text-muted">Nothing is ordered yet. We ask twice above ₹2,000.</p>
      <Answer yes={`Yes, I’m sure: ${rupees(total)}`} onSay={onSay} />
    </section>
  );
}
