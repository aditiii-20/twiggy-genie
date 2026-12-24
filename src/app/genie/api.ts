export interface Profile {
  email: string | null;
  city: string;
  address: string | null;
  diet: string;
  allergens: string[];
  untrackedAllergens: string[];
  budget: number | null;
}
export interface Line {
  dishId: string;
  name: string;
  quantity: number;
  unitPrice: number;
}
export interface Cart {
  restaurant: { id: string; name: string } | null;
  items: Line[];
  total: number;
  overBudget: boolean;
  problem: { code: string; message: string } | null;
}
export interface Order {
  orderId: string;
  status: string;
  arrivesAt: string | null;
  canCancel: boolean;
  restaurant: { name: string };
  lines: Line[];
  total: number;
}

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;

const OFFLINE = "We couldn’t reach Twiggy. Check your connection and try again.";

/** Returns the answer, or throws an Error whose message can be shown to the person. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
  } catch {
    throw new Error(OFFLINE);
  }
  const answer = await response.json().catch(() => null);
  if (response.ok) return answer as T;
  if (response.status === 401 && !path.startsWith("/api/auth/")) window.location.reload(); // the session ended: show the front page
  throw new Error(describeError(answer));
}

export function describeError(answer: unknown): string {
  const error = (answer as { error?: { message?: string; details?: { field?: string; problem?: string }[] } } | null)?.error;
  const detail = Array.isArray(error?.details) ? error.details[0] : undefined;
  if (detail?.problem) return detail.field ? `${detail.field[0]!.toUpperCase()}${detail.field.slice(1)}: ${detail.problem}.` : detail.problem;
  return error?.message ?? OFFLINE;
}
