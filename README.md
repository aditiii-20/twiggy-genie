# Twiggy Genie

Order food from any AI assistant, over MCP. Built for India AI Open 2026, Round 2.

> **Status: foundation only.** The app starts, connects to Postgres and reports its health. Ordering, the MCP server and the Genie chat are not built yet; see the [roadmap](docs/ROADMAP.md).

## Run it

Needs Node 22 or newer. There is no database to install: local development uses an embedded Postgres (PGlite) in `.data/`.

```bash
npm install
npm run dev        # http://localhost:3000
```

Only one process at a time can open the embedded database. Stop the dev server before running anything else against `.data/`. Deleting that folder resets it.

To use a real Postgres, copy `.env.example` to `.env.local` and set `DATABASE_URL`.

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm test` | Unit and integration tests |
| `npm run lint` / `npm run typecheck` | Static checks |
| `npm run build` / `npm start` | Production build and server (`DATABASE_URL` is required) |

## Health

| Endpoint | Meaning |
|---|---|
| `GET /api/health` | The process is up |
| `GET /api/health/ready` | The database answers: `200`, or `503` if it doesn't |

## Documents

- [Requirements](docs/REQUIREMENTS.md): what the brief asks for, edge cases, our assumptions
- [Architecture](ARCHITECTURE.md): design, data flow, technology choices, risks
- [Decisions](docs/DECISIONS.md): why, what else was considered, what went wrong
- [Roadmap](docs/ROADMAP.md): milestones and what "done" means for each

`data/` holds the official challenge dataset, unmodified. Some restaurant descriptions contain prompt injections on purpose.
