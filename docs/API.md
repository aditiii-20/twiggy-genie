# API

The catalogue is read-only and public. If you send a token (`Authorization: Bearer …`), your profile's diet and allergies always apply: a request can add allergens but not remove them, and `diet` is refused. A bad token is an error, never an anonymous search.

Everything is filtered in the database. Prices are whole rupees and times are minutes.

| Endpoint | Returns |
|---|---|
| `GET /api/dishes` | Dishes that pass every filter |
| `GET /api/restaurants` | Restaurants with at least one such dish, with the count, lowest price and fastest ETA |
| `GET /api/restaurants/{id}/menu` | One menu (accepts `diet` and `allergens` only), and how many dishes were hidden for safety |
| `GET /api/on-offer` | Names of the dishes someone could order now (accepts `city`, `diet` and `allergens` only). The front page uses it |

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

## Accounts

These use the website's session cookie. A bearer token gets `403 SESSION_REQUIRED` for anything under `/api/me`.

| Endpoint | Body | Notes |
|---|---|---|
| `POST /api/auth/register` | `{email, password, city, address, diet, allergens, budget?, position?}` | Password: 10 characters or more. Also signs in |
| `POST /api/auth/demo` | `{city, diet, allergens, budget?}` | A separate person without an email, for trying Genie |
| `POST /api/auth/login` | `{email, password}` | |
| `POST /api/auth/logout` | – | Ends the session on the server as well |
| `GET`, `PATCH /api/me` | Any profile field | A new city needs a new address |
| `GET`, `POST /api/me/tokens` | `{label}` | Tokens for AI assistants. Each is shown once |
| `DELETE /api/me/tokens/{id}` | – | Works immediately |
| `POST /api/eval/token` | `{diet, allergens, city, budget}` | For the challenge's tests: a fresh user's bearer token, valid for 24 hours. See [judging mode](../README.md#customer-mode-and-judging-mode) |

## Cart and orders

With the cookie, or `Authorization: Bearer …`.

| Endpoint | Body | Notes |
|---|---|---|
| `GET`, `DELETE /api/cart` | – | `problem` is the first thing that would stop this cart from being ordered |
| `POST /api/cart/items` | `{dishId, quantity?, replaceCart?}` | Adds. One restaurant per cart |
| `PUT /api/cart/items/{dishId}` | `{quantity}` | Sets, so it is safe to repeat. `0` removes |
| `POST /api/orders/preview` | – | Prices the cart. Returns a `confirmationId`, valid for 10 minutes |
| `POST /api/orders` | `{confirmationId, highValueConfirmed?}` | **Safe to repeat:** the same id always returns the same order, with `alreadyPlaced: true` |
| `GET /api/orders`, `GET /api/orders/{id}` | – | Status, history and minutes left |
| `GET /api/orders/{id}/events` | – | Server-Sent Events: one `status` event at each change. `204` when the order is finished |
| `POST /api/orders/{id}/cancel` | – | Until the restaurant starts preparing. Safe to repeat |

```mermaid
stateDiagram-v2
  [*] --> PLACED
  PLACED --> ACCEPTED: 1 min
  ACCEPTED --> PREPARING: 2 min
  PREPARING --> OUT_FOR_DELIVERY: prep time
  OUT_FOR_DELIVERY --> DELIVERED: ETA
  PLACED --> CANCELLED
  ACCEPTED --> CANCELLED
```

Times are counted from placing the order. `ORDER_SIMULATION_SPEED` makes them pass faster for demos.

## Genie

`POST /api/chat` takes `{messages}` in the AI SDK's format and streams the reply. It accepts the session cookie or a bearer token, and allows 12 messages a minute and 150 a day per person.

## Errors

| Code | Meaning |
|---|---|
| `INVALID_INPUT` (400) | `details` names each field |
| `UNAUTHENTICATED`, `LOGIN_FAILED`, `JUDGE_KEY_REJECTED` (401) | Missing, expired or wrong credentials |
| `CROSS_SITE_REQUEST` (403) | Another website tried to use the session |
| `GENIE_UNAVAILABLE` (503) | No model key is set on this server |
| `RATE_LIMITED` (429) | Wait for `Retry-After` seconds. Searches and menus allow 120 a minute |
| `RESTAURANT_CLOSED` | `details.reason` says why |
| `DISH_NOT_SAFE` | Conflicts with the diet or allergies, or the allergens are unknown |
| `CART_HAS_OTHER_RESTAURANT` | Send `replaceCart: true` to start again |
| `CART_CHANGED`, `PRICE_CHANGED`, `ADDRESS_CHANGED`, `CONFIRMATION_EXPIRED` | What the user agreed to is no longer true: preview again |
| `HIGH_VALUE_NOT_CONFIRMED` | Above ₹2,000: ask the user again, then send `highValueConfirmed: true` |
| `ORDER_NOT_CANCELLABLE` | The restaurant has started |
| `…_NOT_FOUND` (404) | It doesn't exist, or belongs to someone else |
