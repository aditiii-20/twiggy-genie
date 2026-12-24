# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open 2026, Round 2.

> **Status: catalogue and core ordering ready.** Safe search, order preview and order placing work over a REST API. Sign-up, carts, order tracking, the MCP server and the Genie chat are not built yet; see the [roadmap](docs/ROADMAP.md).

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
| `npm test` | Unit and integration tests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run build` / `npm start` | Production build and server (`DATABASE_URL` is required) |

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
- **To end judging access**, change or remove `JUDGE_KEY` and restart or redeploy. Judging tokens already issued stop working. Otherwise they last 24 hours.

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
