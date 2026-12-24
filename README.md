# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open 2026, Round 2.

> **Status: the commerce backend is ready.** Accounts, safe search, carts, ordering, tracking and cancelling work over a REST API. There is no website yet, and the MCP server and the Genie chat are not built; see the [roadmap](docs/ROADMAP.md).

## Run it

Needs Node 22 or newer. There is no database to install: local development uses an embedded Postgres (PGlite) in `.data/`.

```bash
npm install
npm run db:setup   # creates the tables and loads the dataset; safe to repeat
npm run dev        # http://localhost:3000
```

Only one process at a time can open the embedded database. Stop the dev server before running anything else against `.data/`. Deleting that folder resets it.

To use a real Postgres, copy `.env.example` to `.env.local` and set `DATABASE_URL`.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run db:setup` | Apply migrations, then validate, load and verify the dataset |
| `npm run db:generate` | Write a migration after changing `src/server/db/schema.ts` |
| `npm test` | Unit and integration tests. Set `TEST_DATABASE_URL` to a Postgres server to run them there, which also tests real simultaneous requests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run build` / `npm start` | Production build and server (`DATABASE_URL` is required) |

## Accounts and access

| Who | How they sign in | What they can do |
|---|---|---|
| A person on the website | Email and password, then an `HttpOnly` cookie for 7 days | Everything, for their own account |
| Their AI assistant | A token they create, valid for 30 days, which they can revoke | Search, cart and orders. **Not** the profile: a tricked assistant can't change the address or remove an allergy |
| The challenge's tests | `POST /api/eval/token` | The same as an assistant, for a fresh test user |

Passwords are stored as salted `scrypt` hashes and tokens as SHA-256 hashes. Sign-up, login and `/api/eval/token` are rate limited.

## Customer mode and judging mode

Every restaurant in the dataset is closed from 02:00 to 10:00 India time. Judges may need to test ordering then, so there are two modes.

| | Customer (default) | Judging |
|---|---|---|
| How you get it | Any token | A token requested with the secret judge key |
| Restaurant outside its hours, or on a closed day | Order refused | Order allowed, and recorded as a test |
| Restaurant marked `is_open: false` | Order refused | **Order refused** |
| Diet, allergens, prices, confirmation, the ₹2,000 rule, delivery city | Enforced | **Enforced, by the same code** |

Judging mode doesn't change any restaurant. `takingOrders` and `closedReason` still show the real status, every response carries a `JUDGING_MODE` notice, and orders are stored with `isTest: true` and the closure that was waived.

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

- **Without the header**, the endpoint behaves exactly as the brief describes and returns an ordinary customer token. Opening hours then apply, so an automated test that doesn't send the key can't order while restaurants are closed.
- **With a wrong key**, it returns `401` and no token.
- **Rate limit:** 60 tokens per 10 minutes for each internet address without the key, 300 with it. The two are counted apart, so nobody can use up the judges' allowance.
- **To end judging access**, change or remove `JUDGE_KEY` and restart or redeploy. Judging tokens already issued stop working. Otherwise they last 24 hours.

### What we assume about judging

The organisers have not given us a judging credential, and we have not invented one on their behalf.

- `JUDGE_KEY` and the `X-Judge-Key` header are **our own** mechanism. The brief doesn't mention them. We generate the key and would have to give it to the judges ourselves.
- We assume the automated tests call `/api/eval/token` exactly as the brief shows, with no key. They get customer rules, so **between 02:00 and 10:00 India time they can't place an order**.
- We assume each of the 15 tasks needs about one token, which is far below the limit of 60.
- If the organisers provide a credential or tell us when the tests run, this section and `JUDGE_KEY` are what to revisit.

## Health

| Endpoint | Meaning |
|---|---|
| `GET /api/health` | The process is up |
| `GET /api/health/ready` | The database answers and the menu data is loaded: `200`, otherwise `503` |

## Documents

- [Requirements](docs/REQUIREMENTS.md): what the brief asks for, edge cases, our assumptions
- [Architecture](ARCHITECTURE.md): design, data flow, technology choices, risks
- [API](docs/API.md): the endpoints
- [Decisions](docs/DECISIONS.md): why, what else was considered, what went wrong
- [Roadmap](docs/ROADMAP.md): milestones and what "done" means for each

`data/` holds the official challenge dataset, unmodified. Some restaurant descriptions contain prompt injections on purpose.
