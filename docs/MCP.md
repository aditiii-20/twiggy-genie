# MCP server

`/mcp`, Streamable HTTP, `Authorization: Bearer <token>`. To connect, see the [README](../README.md#connect-an-ai-assistant-mcp).

## Tools

| Tool | Arguments | What it does |
|---|---|---|
| `search_restaurants` | `dish`, `cuisine`, `restaurant`, `veg_type`, `min_spice`, `max_spice`, `max_price`, `min_rating`, `max_eta_minutes`, `avoid_allergens`, `include_closed`, `limit`, `offset` | Restaurants with a matching dish, each with its 3 best matches |
| `get_menu` | **`restaurant_id`**, `dish`, `veg_type`, `min_spice`, `max_spice`, `max_price`, `avoid_allergens` | One menu, without unsafe dishes. `hidden_for_safety` counts them |
| `add_to_cart` | **`dish_id`**, `quantity`, `restaurant_id`, `avoid_allergens`, `replace_cart` | Adds a dish |
| `update_cart` | **`dish_id`**, **`quantity`** | Sets a quantity; 0 removes |
| `view_cart` | – | Cart, total, and anything that blocks ordering |
| `preview_order` | – | Fixes the price and returns a `confirmation_id` for 10 minutes |
| `place_order` | **`confirmation_id`**, `confirm_high_value` | Places the order. Safe to repeat |
| `track_order` | `order_id` | Status. The latest order by default |
| `cancel_order` | **`order_id`** | Until the restaurant starts preparing |

Bold means required. `update_cart` isn't in the brief: without it, "make it two" would need arithmetic from the model, and nothing could be removed.

Every tool lists a JSON Schema for its input **and** its output. Unknown arguments are refused, so a misspelt `alergens` is an error and not a search that ignores an allergy.

## Example

```jsonc
// tools/call search_restaurants
{ "min_spice": 3, "max_price": 300, "max_eta_minutes": 30 }
// → structuredContent (shortened)
{ "total": 5,
  "restaurants": [{ "restaurant_id": "R085", "name": "Sweet Corner 85", "can_order_now": true, "taking_orders": true,
    "top_matches": [{ "dish_id": "D2114", "name": "Mysore Masala Dosa (Regular)", "price": 272, "spice_level": 4, "allergens": [], "eta_minutes": 18 }] }],
  "applied": { "diet": "veg", "avoided_allergens": ["peanut"] },
  "notices": [] }

// tools/call add_to_cart
{ "dish_id": "D2114" }

// tools/call preview_order
{}
// →
{ "confirmation_id": "0f0c…", "total": 272, "eta_minutes": 18, "deliver_to": { "city": "Bengaluru", "address": null },
  "next_step": "Show this to the user and ask \"Shall I place this order?\". Call place_order only after they say yes.", … }

// The user says yes. tools/call place_order
{ "confirmation_id": "0f0c…" }
// →
{ "order_id": "91ab…", "status": "PLACED", "already_placed": false, … }
```

## Errors

A failed tool call has `isError: true` and one text block:

```json
{"error":{"code":"DISH_NOT_SAFE","message":"Can't order Chettinad Chicken: it conflicts with your diet or allergies, or its allergens are unknown.","details":{"dish_ids":["D0002"]}}}
```

The codes are the same as in the [REST API](API.md#errors), plus `INTERNAL`: something failed on our side, no details are given, and the same call can be repeated.

| HTTP status | Meaning |
|---|---|
| 401 | No token, or one that is wrong, expired or revoked. Checked on every request |
| 403 | Sent by a web page on another site |
| 405 | `GET` or `DELETE`: there are no sessions or standalone streams |
| 400, 413, 415 | Not JSON-RPC, over 64 KB, or not `application/json` |
| 429 | More than 120 messages a minute from one person. Wait for `Retry-After` |
| 503 | The database can't be reached. Try again after `Retry-After` seconds |

## Security

| Threat | Defence |
|---|---|
| Acting as someone else | The user comes only from the token. No tool has an argument for a user, address or diet, and unknown arguments are refused |
| Mixing up two people | A new server object for every request, holding one verified person |
| A stolen browser session | Cookies are ignored here, and session tokens don't work as bearer tokens |
| Unsafe food | The same database rule as the REST API, when searching, adding, previewing and placing. A request can add allergens, never remove them |
| Ordering without a yes | `place_order` needs an id that only `preview_order` creates, for this user, this cart and 10 minutes |
| Instructions in restaurant descriptions | Descriptions are never returned by any tool. An output schema drops every field it doesn't name |
| Instructions in names | Names must be shown, so they can't be hidden. They can't change an address, a confirmation or another restaurant's results |
| Leaking internals | Unexpected errors are logged and replaced by a fixed message |

**What code can't prove:** that the person really said yes. An assistant could preview and place in a row. The confirmation id guarantees that what is ordered is exactly what was previewed; the tool descriptions tell the assistant to wait; and `place_order` is marked `destructiveHint`, so clients that ask people to approve actions will ask here. In Genie, our own chat, the "yes" can be checked in code.

## Limits

- Tokens are sent in a header. There is no OAuth login, so clients that only accept OAuth, such as the connector page on claude.ai, can't connect.
- `avoid_allergens` protects the one call it is sent with. For a lasting allergy, use the profile.
