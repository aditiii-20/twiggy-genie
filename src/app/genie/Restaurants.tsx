import { DishPhoto } from "./Art";
import { rupees } from "./api";

/** The part of the search tool's answer that the cards show. */
export interface Found {
  restaurants?: {
    restaurant_id: string;
    name: string;
    cuisine: string;
    rating: number;
    fastest_eta_minutes: number;
    top_matches: { dish_id: string; name: string; price: number }[];
  }[];
}

/** What a search found, straight from the server. The button only writes a message: Genie and its checks do the rest. */
export function Restaurants({ data, active, onSay }: { data: Found; active: boolean; onSay: (text: string) => void }) {
  const found = (data.restaurants ?? []).filter((r) => r.top_matches.length > 0).slice(0, 8);
  return (
    <ul aria-label="Restaurants found" className="shelf settle -mx-1 gap-3 px-1 pb-4 pt-2">
      {found.map((r) => {
        const dish = r.top_matches[0]!;
        return (
          <li key={r.restaurant_id} className="flex w-52 shrink-0 flex-col overflow-hidden rounded-2xl bg-card shadow-plate">
            <div className="relative bg-cream">
              <DishPhoto name={dish.name} className="mx-auto h-36 w-full" />
              <span className="absolute bottom-2 left-2 rounded-md bg-ink px-2 py-0.5 text-xs font-bold text-white">{r.fastest_eta_minutes} min</span>
            </div>
            <div className="flex flex-1 flex-col p-3">
              <p className="flex items-start justify-between gap-2 font-display text-lg font-bold leading-tight">
                {r.name}
                <span className="shrink-0 rounded-md bg-ok px-1.5 py-0.5 font-sans text-xs text-white"><span className="sr-only">Rated </span>{r.rating.toFixed(1)}<span aria-hidden> ★</span></span>
              </p>
              <p className="text-sm text-muted">{r.cuisine}</p>
              <p className="mb-3 mt-2 flex-1 text-sm font-medium">{dish.name}, <span className="tabular-nums">{rupees(dish.price)}</span></p>
              {active && <button onClick={() => onSay(`I’ll have the ${dish.name} from ${r.name}`)} aria-label={`Pick ${dish.name} from ${r.name}`} className="rounded-xl border border-ok py-1.5 font-bold text-ok hover:bg-ok hover:text-white">Pick this</button>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
