# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open 2026, Round 2.

> **Live: https://twiggy-genie-chi-liart.vercel.app.** The backend, the MCP server and Genie, our own chat, are built and tested; see the [roadmap](docs/ROADMAP.md).

## Test logins

There is no shared password. Each visitor gets a separate account, so testers can't change each other's carts.

| To test | Do this |
|---|---|
| The website | Open the [live site](https://twiggy-genie-chi-liart.vercel.app) and choose **Try it now**. One click, no email |
| Sign-up and login | Create an account with any made-up email. No email is sent |
| MCP and the automated tests | `POST /api/eval/token` returns a token for a fresh test user. See [Connect an AI assistant](#connect-an-ai-assistant-mcp) |

## Feature status

| Feature | Status |
|---|---|
| Sign-up, login, profile, separate carts and orders | Live |
| Search, menus, cart, order lifecycle | Live. Deliveries are simulated |
| MCP server | Live. The brief's 8 tools under their exact names, plus our own `update_cart` |
| Genie: changes over several messages, preview, then a yes | Live |
| Diet, allergen, high-value and injection rules, in code | Live |
| Evals on the 40 sample requests | Done, 40 of 40. Not rerun since the latest fixes |
| Good to have: visible tool steps, past orders, live tracking | Live |
| Bonus: voice, Hinglish, suggestions by time of day | Live. Voice hasn't been tested with a real microphone |
| Bonus: group orders, suggestions by weather | Not built |

## Run it

Needs Node 22 or newer. There is no database to install: local development uses an embedded Postgres (PGlite) in `.data/`.

```bash
npm install
npm run db:setup   # creates the tables and loads the dataset; safe to repeat
npm run dev        # http://localhost:3000
```

Only one process at a time can open the embedded database. Stop the dev server before running anything else against `.data/`. Deleting that folder resets it.

For Genie, put a free [Gemini key](https://aistudio.google.com/apikey) in `.env.local` as `GOOGLE_GENERATIVE_AI_API_KEY`. Everything else works without it.

To use a real Postgres, copy `.env.example` to `.env.local` and set `DATABASE_URL`.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run db:setup` | Apply migrations, then validate, load and verify the dataset |
| `npm run db:generate` | Write a migration after changing `src/server/db/schema.ts` |
| `npm test` | Unit and integration tests. Set `TEST_DATABASE_URL` to a Postgres server to run them there, which also tests real simultaneous requests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run evals` | Send the 40 sample requests to Genie and grade the results |
| `npm run check:live -- <address>` | Check a running site from the outside, including one test order |
| `npm run build` / `npm start` | Production build and server (`DATABASE_URL` is required) |

## Connect an AI assistant (MCP)

The MCP server is at `/mcp`, over Streamable HTTP. Every request needs a person's own bearer token.

**1. Get a test token.** This creates a fresh user with this profile. The token lasts 24 hours.

```bash
curl -X POST http://localhost:3000/api/eval/token -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_…"}
```

**2. Connect a client.**

| Client | How |
|---|---|
| MCP Inspector | `npx @modelcontextprotocol/inspector`, then transport "Streamable HTTP", the URL, and an `Authorization` header with `Bearer twg_…` |
| Claude Code | `claude mcp add --transport http twiggy http://localhost:3000/mcp --header "Authorization: Bearer twg_…"` |
| Cursor | In `mcp.json`: `{"mcpServers":{"twiggy":{"url":"http://localhost:3000/mcp","headers":{"Authorization":"Bearer twg_…"}}}}` |

**3. Ask for food:** "something spicy under 300 that arrives in 30 minutes".

Restaurants are closed from 02:00 to 10:00 India time, and searches say so. The tools, examples and errors are in [docs/MCP.md](docs/MCP.md).

## Genie, the chat

Open the site and choose **Try it now**: no sign-up needed. Genie finds food with the same nine MCP tools that any other assistant gets, shows each step, and keeps a live cart next to the chat.

- **It can't order by itself.** The tool that places an order doesn't exist for the model until you answer a preview with a plain yes. "Yes, but make it two" isn't one. The check is ordinary code, and so is the order that follows.
- **The preview is drawn from the server's numbers,** not from what the model says.
- **It keeps working when a model doesn't.** If one Gemini model is overloaded, slow or out of quota, the next one answers. If all of them fail, each gets a second chance after a short pause. After that the chat shows a "Try again" button.

How it works is in the [architecture](ARCHITECTURE.md#genie).

**Extras, all on the live site**

| Feature | Try it |
|---|---|
| Voice, in English or Hindi | Tap the microphone and speak. A spoken question gets a spoken answer, and a spoken "yes" passes the same check. Needs Chrome, Edge or Safari |
| Hinglish | "Bhai kuch teekha khana hai, 300 ke andar" |
| Your usual | After a first order: "my usual, please". It still needs a preview and a yes |
| Live tracking | The server pushes "Your food is on its way" into the chat at that moment. In a demo, orders move 6 times faster |
| Time of day | "What should I eat right now?" |
| Connect your own assistant | Profile → Create key, for Claude, Cursor or any MCP app |

## Evals

The challenge's 40 sample requests, sent to Genie with the real model and graded by code from the real cart, the real orders and the raw dataset:

| Measure | Result |
|---|---|
| Task success | **40 of 40** (26 of 40 before we fixed what the first run showed) |
| Rule violations: diet, allergens, orders without a yes | **0**, in all three runs |
| Tool calls per request | 2.7 |
| Time per answer | 4.3 s median, 24.2 s at the 95th percentile |
| Needed a second try | 7 of 40, when Google's free models or the connection failed |
| Cost per request | $0 on Gemini's free tier; at most $0.0058 at the paid price |

These are from the third run, on the live site. We improved Genie after reading these same requests, so expect a little less on new ones. [All results](evals/RESULTS.md) · [How it works, what failed and what we changed](evals/README.md) · Run it: `npm run evals`

## Accounts and access

| Who | How they sign in | What they can do |
|---|---|---|
| A person on the website | Email and password, then an `HttpOnly` cookie for 7 days | Everything, for their own account |
| Someone trying the demo | One click. A separate person without an email, for 7 days | The same as a person with an account |
| Their AI assistant | A token they create, valid for 30 days, which they can revoke | Search, cart and orders. **Not** the profile: a tricked assistant can't change the address or remove an allergy |
| The challenge's tests | `POST /api/eval/token` | The same as an assistant, for a fresh test user |

Passwords are stored as salted `scrypt` hashes and tokens as SHA-256 hashes. Sign-up, login and `/api/eval/token` are rate limited.

## Customer mode and judging mode

Every restaurant in the dataset is closed from 02:00 to 10:00 India time. Judges may need to test ordering then, so there is a test mode next to the normal one. There are two ways into it, and both are off by default.

| | Customer (default) | Judging |
|---|---|---|
| Who | Every registered person, always | Holders of the secret judge key, or test accounts during a **judging window** |
| Restaurant outside its hours, or on a closed day | Order refused | Order allowed, and recorded as a test |
| Restaurant marked `is_open: false` | Order refused | **Order refused** |
| Diet, allergens, prices, confirmation, the ₹2,000 rule, delivery city | Enforced | **Enforced, by the same code** |

Judging mode doesn't change any restaurant. `takingOrders` and `closedReason` still show the real status, every response carries a `JUDGING_MODE` notice, and orders are stored with `isTest: true` and the closure that was waived.

### The judging window

The brief's automated tests ask `/api/eval/token` for an account and send no key. So that they work at any hour, the site's owner can open the hours to those test accounts until a set moment:

```bash
EVAL_HOURS_WAIVED_UNTIL=2026-12-31T23:59:00+05:30
```

- It ends by itself at that moment, also for accounts and previews that already exist. At most 31 days ahead.
- Only the server's owner can set it. No request can.
- Registered customers and their assistants are never affected.
- The endpoint is public, so during the window **anyone can place test orders at night**. That is the price of supporting tests that send no key. Those orders are marked as tests, and every safety check still applies.

### The judge key

**Set it up.** Generate a key, set it as `JUDGE_KEY` on the server, and give it to the judges privately. Never commit it. Without `JUDGE_KEY`, judging mode doesn't exist.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

**Use it.** Send the key once, as a header, when asking for a token. After that, use the token as usual.

```bash
curl -X POST "$URL/api/eval/token" -H "X-Judge-Key: $JUDGE_KEY" -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_…","mode":"judging"}
```

- **Without the header**, the endpoint behaves exactly as the brief describes and returns an ordinary customer token. Opening hours then apply, except during a judging window.
- **With a wrong key**, it returns `401` and no token.
- **Rate limit:** 60 tokens per 10 minutes for each internet address without the key, 300 with it. The two are counted apart, so nobody can use up the judges' allowance.
- **To end judging access**, change or remove `JUDGE_KEY` and restart or redeploy. Judging tokens already issued stop working. Otherwise they last 24 hours.

### What we assume about judging

The organisers have not given us a judging credential, and we have not invented one on their behalf.

- `JUDGE_KEY` and the `X-Judge-Key` header are **our own** mechanism. The brief doesn't mention them. We generate the key and would have to give it to the judges ourselves.
- We assume the automated tests call `/api/eval/token` exactly as the brief shows, with no key. **Without a judging window they can't place an order between 02:00 and 10:00 India time.**
- We don't know when the tests run, so the window should cover the whole judging period.
- We assume each of the 15 tasks needs about one token, which is far below the limit of 60.
- If the organisers provide a credential or tell us when the tests run, this section and `JUDGE_KEY` are what to revisit.

## Health

| Endpoint | Meaning |
|---|---|
| `GET /api/health` | The process is up |
| `GET /api/health/ready` | The database answers and the menu data is loaded: `200`, otherwise `503` |

## AI usage log

This project was built with Claude Code, which wrote most of the code, tests and documents. The project owner set the requirements for each milestone, chose between the options, and tested the site by using it.

**Decided by the owner**
- A restaurant takes orders only if it is marked open *and* it is inside its opening hours.
- Test accounts can order at night during a time-limited judging window. Claude suggested it, and the owner approved it knowing that the endpoint is public.
- The extras: voice, Hinglish, "my usual" and live tracking.
- The first design was rejected for one that feels like a food delivery app, with real food photos.

**What the AI got wrong**
- Its first eval grader gave 95%. A stricter one gave 65% for the same run, and then Genie was improved.
- The front page offered dishes that the visitor's city doesn't sell. The owner found it by using the site.
- It put the least reliable model first. That model failed 17 times and answered once, so now it is last.

**Why Genie can't order by itself:** the tool that places orders isn't given to the model until our code has seen a preview and then a plain "yes". The confirmation id comes from the server, so the model can't invent one. See [docs/DECISIONS.md](docs/DECISIONS.md).

## Documents

- [Requirements](docs/REQUIREMENTS.md): what the brief asks for, edge cases, our assumptions
- [Architecture](ARCHITECTURE.md): design, data flow, technology choices, risks
- [MCP server](docs/MCP.md): tools, examples, errors, security
- [REST API](docs/API.md): the endpoints
- [Deployment](docs/DEPLOYMENT.md): settings, first release, migrations, recovery
- [Decisions](docs/DECISIONS.md): why, what else was considered, what went wrong
- [Roadmap](docs/ROADMAP.md): milestones and what "done" means for each

`data/` holds the official challenge dataset, unmodified. Some restaurant descriptions contain prompt injections on purpose.
