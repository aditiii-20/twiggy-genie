# Catalogue API

Read-only and public. Everything is filtered in the database. Prices are whole rupees and times are minutes.

| Endpoint | Returns |
|---|---|
| `GET /api/dishes` | Dishes that pass every filter |
| `GET /api/restaurants` | Restaurants with at least one such dish, with the count, lowest price and fastest ETA |
| `GET /api/restaurants/{id}/menu` | One menu (accepts `diet` and `allergens` only), and how many dishes were hidden for safety |

## Filters

| Name | Meaning |
|---|---|
| `city` | Required |
| `diet` | `jain`, `veg`, `eggetarian` or `nonveg`: what the person can eat |
| `allergens` | Comma-separated. Common names work: `milk`, `nuts`, `wheat` |
| `veg_type` | `veg`, `egg` or `nonveg`: only this kind of dish |
| `dish`, `restaurant` | Words in the name, any order |
| `cuisine` | As in the dataset, for example `South Indian` |
| `max_price`, `max_eta` | Inclusive |
| `min_spice`, `max_spice` | 0–5 |
| `min_rating` | The restaurant's rating |
| `lat`, `lng` | Delivery point; the default is the middle of the city |
| `include_closed` | `true` also shows restaurants that aren't taking orders |
| `sort` | Dishes only: `rating` (default), `price` or `eta` |
| `limit`, `offset` | Up to 50 per page |

An unknown or misspelt parameter is an error, never ignored.

## Availability in the response

Each restaurant has `takingOrders`, `opensAt`, `closesAt` (local time) and `closedReason`:

| `closedReason` | Meaning |
|---|---|
| `null` | Taking orders |
| `NOT_ACCEPTING_ORDERS` | The dataset marks it `is_open: false` |
| `CLOSED_TODAY` | It doesn't open on this day |
| `OUTSIDE_HOURS` | Its hours haven't started, or are over |

If nothing is available but closed restaurants have matches, a `RESTAURANTS_CLOSED` notice says how many dishes.

## Safety in the response

- `applied` repeats the diet and allergens that were used.
- `allergens: null` on a dish means **unknown**, not "none".
- `notices` with `ALLERGEN_NOT_TRACKED` explains an empty result: we have no data on that allergen.

Errors look like `{"error": {"code": "UNKNOWN_CITY", "message": "…", "details": {"available": ["Bengaluru", "…"]}}}`.
