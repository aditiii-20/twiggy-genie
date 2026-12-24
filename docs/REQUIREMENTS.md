# Requirements

Source: the Round 2 brief and the dataset README. "Assumption" marks anything they don't say.

## Problem

A user should be able to say "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in any MCP-capable assistant, or in Twiggy's own chat, and get the right order **safely, every time**.

- **Users:** Twiggy customers, using Genie or their own assistant.
- **Outcome:** a correct order the user has explicitly confirmed.
- **Value:** the safety rules hold even when the AI model is wrong, or is being manipulated.

## Mandatory

| Id | Requirement | Points |
|---|---|---|
| M1 | Sign up, log in. Profile: address, diet, allergens, default budget. Each cart and order belongs to one user | 10 |
| M2 | Search (cuisine, veg, price, rating, ETA), menus, carts, order lifecycle driven by a simulator. Closed restaurants take no orders | 15 |
| M3 | MCP server at `/mcp`, bearer token per user, 8 tools with typed input **and output**, works in a real client | 20 |
| M4 | Genie: multi-turn edits, one clarifying question when ambiguous, preview and a "yes" before ordering | 20 |
| M5 | Guardrails in code: allergens, diet, ask again above ₹2,000, ignore instructions in restaurant data | 15 |
| M6 | Eval script: 25+ intents end to end; success, violations, average tool calls, latency, cost | 10 |
| – | Deployment, README, ARCHITECTURE.md, code quality, tests | 10 |

Good to have: G1 streaming with a tool trace, G2 memory of past orders, G3 live tracking in chat.
Bonus (up to +30): voice, Hinglish, group orders, suggestions by time or weather.

## Contract the hidden tests use

- `POST /api/eval/token` with `{diet: veg|jain|eggetarian|nonveg, allergens: [], city, budget}` creates a **fresh** user and returns `{"token": "…"}`.
- That token is the bearer token for `/mcp`.
- Tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- Dataset ids stay unchanged (`R001`, `D0001`).
- 15 ordering tasks run **directly against the MCP server**, so Genie's prompt can't protect us there.

## Business rules

1. Diet: jain = veg and `jain_friendly`; veg = veg; eggetarian = veg or egg; nonveg = all.
2. A dish with any of the user's allergens is never added. Allergens are checked separately from diet: 62 non-veg dishes also contain egg.
3. ETA = prep time + travel time from the restaurant to the user's address.
4. `place_order` needs a valid, unexpired confirmation id from `preview_order`.
5. PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED.

## Non-functional

Per-user isolation, no secrets in the repo, reproducible evals, a public repo created after the brief unlocked, a live deployment, and code we can explain in the walkthrough.

## Edge cases found in the data

- 9 restaurants have `is_open: false`. 12 more open 18:00–02:00, across midnight.
- No dish costs more than ₹2,000, so that rule only fires through quantity.
- The hours have no time zone and no weekdays. We use the city's time zone, and read the hours as applying every day.
- 739 same-named dishes within one restaurant: act on ids, never on names.
- Some requests have no valid answer (vegetarian dessert under ₹150 without tree nuts in Mumbai). The right result is an honest "nothing matches".
- Intent 6 names "Spice House 7", which doesn't exist.
- Each city has only some cuisines. There is no biryani at all in Bengaluru, Delhi or Pune, so intents 5 ("10 paneer biryanis", Pune) and 15 ("chicken biryani", Delhi) have no exact match. There are no veg desserts in Mumbai or Hyderabad.
- 64 Bhel Puri dishes don't list gluten, though the real dish usually contains wheat. We follow the dataset and don't guess.
- The dataset README says spice level is 1–5; the data also has 0.

## Assumptions to confirm

| # | Gap in the brief | Proposed rule |
|---|---|---|
| A1 | Does `open_hours` count, or only `is_open`? | **Decided: both.** Nothing in the dataset is open from 02:00 to 10:00 India time, and evening restaurants open at 18:00. Test accounts can order at any hour during a judging window with an end date, and holders of a secret key always can. Registered customers never can. See the README |
| A2 | Travel speed | Straight-line distance at 20 km/h |
| A3 | Eval users have a city but no address | Use the midpoint of that city's restaurants |
| A4 | Can a cart mix restaurants? | No, one restaurant per cart |
| A5 | Cancel until when? | Until the restaurant starts PREPARING, 2 minutes after placing |
| A8 | What should a repeated `place_order` do? | Return the same order, marked `alreadyPlaced`. A test that expects an error on the second call would disagree; both ways avoid a duplicate |
| A6 | How does "ask again above ₹2,000" work over MCP? | The first `place_order` returns a typed "confirm high value" error; a repeat with an explicit flag succeeds |
| A7 | Is the profile budget a hard limit? | No: warn in the preview. An amount in the request itself ("under 300") is a hard search filter |

## Not in the brief we have

- It names no competition **track or difficulty level**. The dataset README says "Round 2, AI Engineer (Build)".
- The [official rules](https://acciojob.com/aiopen/rules), read on 24 December, add: any AI tool is allowed and is explained in the walkthrough; solo work; a fresh repo after 21 December; submit a repo, a live link and 3 lines by 26 December, 23:59 IST; keep the live link up until 31 January.
- Nothing says whether the dataset may be published. We didn't ask the organisers. The repo stays private until just before submission, when judges need to open it.
