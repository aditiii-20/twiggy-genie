# Architecture

One Next.js application, one Postgres database. **Everything here exists today**; parts marked *planned* are the agreed design.

```mermaid
flowchart TD
  U[Browser: Genie chat, cart] --> A["Genie agent /api/chat"]
  X[Claude, Cursor, hidden tests] --> M
  A -- same MCP tools --> M["MCP server /mcp"]
  U --> R["Commerce API /api/*"]
  M --> D["Domain services: every rule lives here"]
  R --> D
  D --> P[(Postgres)]
```

**The central idea:** the model proposes, code decides. The hidden tests bypass Genie, so diet, allergen, budget and confirmation rules live in the domain services, beneath both doors. No prompt, client or injected text can reach the database around them.

## Layers

| Layer | Where | May depend on |
|---|---|---|
| Presentation | `src/app` pages, components | server |
| API | `src/app/api/*`, `/mcp` route: parse, authenticate, call a service, format | server |
| AI orchestration | `src/server/agent`: reaches commerce only through MCP tools | MCP client |
| MCP | `src/server/mcp`: tool schemas and thin handlers | domain |
| Business logic | `src/server/domain` | db |
| Dataset loading | `src/server/ingest`, `scripts/db-setup.ts` | domain, db |
| HTTP parsing and errors | `src/server/http` | domain |
| Data access | `src/server/db` | config |
| Config, logging, health | `src/server/config`, `observability`, `health` | – |

ESLint already stops `src/server` from importing `src/app`. Folders are added when they have code in them.

## Database

```mermaid
erDiagram
  cities ||--o{ restaurants : "city"
  cuisines ||--o{ restaurants : "cuisine"
  restaurants ||--o{ dishes : "serves"
  dishes ||--o{ dish_allergens : "contains"
  allergens ||--o{ dish_allergens : "is"
  dishes {
    text id PK "D0001, as in the dataset"
    enum veg_type "veg, egg, nonveg"
    bool jain_friendly "only if veg"
    bool allergens_declared "false = unknown"
    int price "whole rupees"
  }
  restaurants {
    text id PK "R001, as in the dataset"
    time opens_at "local time"
    time closes_at "before opens_at = crosses midnight"
    bool is_open
    int[] closed_days "empty: not in the dataset"
    text untrusted_description "never shown in search"
  }
```

- **Categories:** the dataset has only a restaurant cuisine, so there is no dish category table to fill with guesses.
- **Diet** is two facts about the dish (`veg_type`, `jain_friendly`). What each diet allows is a rule, so it lives in code, in one place.
- **Allergens** are rows with foreign keys, not free text: a misspelt allergen can't be stored.
- **Unknown is not "none".** `allergens_declared` defaults to false, and such a dish is hidden from anyone with an allergy.

`isSafeFor` in `src/server/domain/catalog/safety.ts` is the only definition of "this person may eat this dish". Search and menus use it as a SQL condition; the cart and ordering do too.

`closedReason` in `src/server/domain/catalog/availability.ts` is the only definition of "this restaurant can take an order now": marked open, **and** inside its own hours, in its city's time zone, on a day it opens. After midnight, an 18:00–02:00 restaurant is still on the previous day's shift. Search, menus and the ordering guard `requireTakingOrders` all use it.

```mermaid
erDiagram
  users ||--o{ access_tokens : "signs in with"
  users ||--o| carts : "fills"
  carts ||--o{ cart_items : "holds"
  dishes ||--o{ cart_items : "is"
  users ||--o{ confirmations : "was shown"
  users ||--o{ orders : "placed"
  confirmations ||--o| orders : "becomes at most one"
  restaurants ||--o{ orders : "receives"
  orders ||--|{ order_items : "contains"
  dishes ||--o{ order_items : "is"
  access_tokens {
    text token_hash PK "never the token"
    enum kind "session, assistant, eval"
    text judge_key_hash "only on judging tokens"
  }
  orders {
    bool is_test "placed with judging access"
    text waived_closure "null for every customer order"
    time accepted_at "and every later step, fixed at the start"
    time cancelled_at "only before preparing"
  }
```

## Judging access

A verified token becomes a `Diner` (`src/server/domain/identity/access.ts`), which has `judging: true` only if the token was opened with the current `JUDGE_KEY`, or if it is a test account's token and the time is before `EVAL_HOURS_WAIVED_UNTIL`. Exactly one function reads that to relax a rule: `openingHoursFor`. It is passed to the availability rule, which has a list of the closures that may be waived; anything not listed still blocks. Safety, price and confirmation checks never see the mode.

There are three layers, so one mistake isn't enough: the check when a token is made, the check on every request that the key is still current or the window still open, and a database constraint that refuses a customer's order with waived hours.

## Placing an order exactly once

`placeOrder` runs in one transaction:

1. **Lock the person's cart row.** Cart changes and orders for one person take turns from here. It is always the first lock, so there are no deadlocks.
2. If this confirmation already became an order, return that order. The confirmation id is the idempotency key.
3. Compare the cart and the address with what was confirmed.
4. Run `checkOrder` again: opening hours, diet, allergens, menu, city and prices.
5. Save the order and its dishes, and empty the cart.

Emptying the cart matters: a user who previewed twice holds two valid confirmations, and only the first can order. If anything fails, nothing is saved and the same call can be repeated. A unique constraint on the confirmation id backs this up.

## Order status

There is no background job. The simulator writes the time of every step when the order is placed, and status is read from those times and the clock. It can't get stuck or go backwards.

**Live tracking** uses the same idea. `/api/orders/{id}/events` is a stream of Server-Sent Events. Because every time is known in advance, it sleeps until the next change and asks the database once, instead of polling. A stream lasts 4 minutes, below the platform's limit; the browser then reconnects by itself and says what it saw last, so nothing is repeated or lost. We chose SSE over WebSockets because messages only go one way and Vercel functions can't hold a socket.

**Cancelling.** It is one conditional update that includes the deadline, so it can't race with it.

## Sessions and tokens

Session cookies and bearer tokens share a table but can't replace each other. That keeps one boundary firm: an AI assistant can order, and can't edit the profile the safety rules depend on. Cookies are `SameSite=Lax`, and a request that changes something must also come from our own origin.

Rate limits are counted in Postgres with one atomic statement, because serverless instances share no memory. On Vercel the address comes from the platform's own header; elsewhere all callers share one count, since anyone could forge that header.

## MCP server

```mermaid
flowchart LR
  C[MCP client] -->|"POST /mcp + bearer token"| E["endpoint.ts<br/>origin, token, size"]
  E -->|"one verified Diner"| S["new McpServer<br/>per request"]
  S --> T["tool.ts<br/>validate, run, check output, log"]
  T --> F["tools.ts<br/>9 thin tools"]
  F --> D["Domain services<br/>shared with REST"]
```

| File | Job |
|---|---|
| `endpoint.ts` | Checks the origin and the token before the SDK sees the request |
| `tool.ts` | What every tool shares: validation, one error shape, dropping unlisted fields, logging |
| `schemas.ts` | Field descriptions the model reads, and output shapes |
| `tools.ts` | Turns arguments into a service call. No rule is decided here |

It is **stateless**: any serverless instance can answer any request, and one definition serves the 2025 and 2026 protocol versions. How a profile applies to a request is shared with REST in `src/server/domain/identity/applied.ts`.

## Genie

```mermaid
sequenceDiagram
  participant P as Person
  participant C as /api/chat
  participant M as Gemini
  participant T as MCP server
  P->>C: "something spicy under 300"
  C->>M: profile, cart, what is on offer, 8 tools (no place_order)
  M->>T: search, add_to_cart, preview_order
  T-->>P: preview card, drawn from the tool's answer
  P->>C: "yes"
  Note over C: Code checks: a preview just before, and a plain yes
  C->>M: only one tool: place_order, without arguments
  M->>T: place_order, with the id from the preview
  T-->>P: order placed, live status
```

| File in `src/server/agent` | Job |
|---|---|
| `approval.ts` | Decides whether a message is a yes, and to which preview. No model involved |
| `tools.ts` | Connects to our own MCP server in the same process, for one verified person |
| `models.ts` | Several models that behave like one: the next takes over when one fails |
| `genie.ts` | The instructions and the loop of at most 8 steps |

**Memory** is the person's own orders, most frequent first, added to the instructions with a flag for whether each can still be ordered today. It is judged by today's profile, so an old favourite with a new allergy is out. It only suggests: the cart, the preview and the yes stay.

**Voice** is the browser's own speech recognition and speech synthesis. The recognised sentence is sent like a typed one, so it passes the same rules. We add no audio service and store no audio, but the browser's maker may process speech on its servers, as Chrome does.

**The model proposes, code decides.** The prompt asks Genie to wait for a yes, but nothing depends on it. Without a yes, `place_order` isn't in the list of tools. With one, it is the only tool, it takes no arguments, and the server fills in the confirmation the person saw.

**When to ask and when to act** is the model's judgement, guided by the prompt: any dish, cuisine, taste, price or time is enough to search; "something nice" isn't, and gets one question.

**The conversation is sent by the browser** and could be edited there. That gives nobody any power: a changed message can only affect its sender, and every rule is checked again by the tools, against the database.

## Data flow: one order

1. The user types a request. Genie's model calls `search_restaurants` with structured filters.
2. The MCP route turns the bearer token into a user id. The model never supplies a user id.
3. The service adds that user's diet and allergens to the query, so unsafe dishes aren't returned.
4. `add_to_cart` checks the same rules again: an id can be guessed or remembered.
5. `preview_order` calls `requireTakingOrders`, re-reads prices, then stores a confirmation: user, cart hash, total, expiry.
6. The user says yes. `place_order` checks availability again, as the restaurant may have closed, and turns the confirmation into an order **in the same transaction**. A changed cart, an expired id or another user's id fails. A second use returns the first order.
7. Status is computed from the order's age, so tracking needs no background worker.

## Prompt injection

There is no list of bad phrases, because attackers just reword. Instead, the attack has nothing to grab: the address comes only from the profile, ordering needs a confirmation, and no tool or endpoint ever returns a description. That last part matters because code couldn't stop an external assistant from *repeating* a lie it had read there.

## Technology

| Choice | What and where | Why this one | What it costs us |
|---|---|---|---|
| TypeScript 5.9 | Everything | One language and shared types from database to UI | TypeScript 7 is out, but Next's lint config needs below 6.1 |
| Next.js 16 | UI, REST, `/mcp`, chat | One deploy and one URL. A separate Express or FastAPI service adds CORS, a second deploy and duplicate types | Serverless: no background jobs, no in-memory state |
| Postgres (Neon) | All state | Orders need transactions and constraints. MongoDB would move those checks into our code | Cold starts and connection limits, so a small pool and the pooled URL |
| PGlite | Local development and tests | Real Postgres in-process: no Docker, isolated tests | One process at a time; slow first start |
| Drizzle, drizzle-kit | Data access, migrations | Typed, close to SQL, small. Prisma is heavier for this size | Its error messages can include parameters; our logger strips them |
| tsx | Runs the setup script | Node can't resolve our `@/` imports by itself | Development only |
| Zod 4 | Env, API and tool schemas | One schema gives validation, types and the MCP JSON Schema | Runtime cost, negligible here |
| MCP TypeScript SDK v2 | `/mcp` | Stable, a fresh server per request, serves 2025-era clients too | Recent, so fewer examples; test with a real client early |
| Vercel AI SDK 7 | Genie | Streaming, tool loop, chat state, swappable model | A fast-moving API; we read the docs shipped inside the package |
| Gemini, several models | Genie's model | The brief suggests both; **our evals choose**, not opinion | Free-tier limits could interrupt an eval run |
| Own sessions | Login and MCP tokens | One token table serves both. `scrypt` for passwords, tokens stored hashed | Security code we must test ourselves |
| Vitest | Tests | Fast, TypeScript-native | – |
| `@vercel/functions` | Closes idle database connections before Vercel pauses an instance | Vercel's documented way; our own timers stop when the instance does | One small dependency that does nothing elsewhere |
| Vercel, JSON logs, `/ready` | Hosting and monitoring | Enough for this scale; no monitoring vendor needed | Short log retention |

**Left out on purpose**

- *Vector database:* cuisine, price and spice are structured fields. SQL is exact, and safety filters must be.
- *LangGraph or another agent framework:* one agent and eight tools is a loop, not a graph.
- *Redis, Kafka, microservices:* Postgres already holds the state, and nothing here needs a queue.
- *Docker:* Vercel doesn't use it, and PGlite covers local work.

## Risks

| Risk | Response |
|---|---|
| A real MCP client rejects our server | Connect a real client the day the first tool exists |
| Free-tier rate limits during evals or judging | Provider behind one setting; evals that can resume |
| Cold start slows the first hidden test | Measure it on the live site |
| `/api/eval/token` is public by contract | 24-hour tokens and a limit per address. A flood from many addresses could still create many users |
| Two `place_order` calls race | Solved with a lock, and tested on a real Postgres |
| Four days to the deadline | Mandatory first, deploy early, bonus last |
