# Decision log

Newest last. **Accepted** is in the code. **Proposed** will be settled when that part is built.

| # | Decision | Alternatives | Why | Status |
|---|---|---|---|---|
| 1 | One Next.js app | Separate API, MCP and web services | One deploy, shared types, less to break in four days | Accepted |
| 2 | Postgres everywhere: PGlite locally, Neon live | Docker Postgres, SQLite, MongoDB | Same SQL dialect in tests and production, nothing to install | Accepted |
| 3 | Rules in domain services | Rules in the prompt, or in each MCP handler | Hidden tests bypass Genie; two doors must not mean two copies | Proposed |
| 4 | Genie reaches commerce through `/mcp` like any client | Call services directly | The brief asks for the same tools, and our evals then test the real path | Proposed |
| 5 | Order status computed from elapsed time | Cron, queue, worker | Nothing runs between requests on Vercel; it is also deterministic to test | Proposed |
| 6 | MCP SDK v2 | v1 | v2 is the stable line, stateless per request, and still serves older clients by default | Proposed |
| 7 | Separate liveness and readiness | One health route | A database outage shouldn't look like a dead process | Accepted |
| 8 | Read env on first use | Validate at import | Otherwise `next build` needs production secrets | Accepted |

## Problems found

**2026-12-24: database errors hid their cause, and could leak data.** Tests passed, but running against an unreachable database logged only `Failed query: select 1 params:`. Drizzle wraps the driver's error, and its message includes bound parameters, which would later mean emails and token hashes. The AI-written logger printed that wrapper. It now logs the innermost cause; `tests/unit/log.test.ts` covers it.

**2026-12-24: health check timeout too tight.** PGlite's first query took 5.1 s against a 6 s limit. Raising it to 10 s was a guess, and the next run took 9.3 s. Measured on its own: 3.5 s to create the database, 0.2 s to restart, under 5 ms per query. So the cost is one-off and local. The embedded database now gets 30 s and a live one keeps 6 s.

**2026-12-24: newest versions don't fit together.** TypeScript 7 is current, but `eslint-config-next` 16.5 requires below 6.1. Pinned to 5.9. ESLint is held at 9, which npm now marks unsupported, as a cautious choice; 10 hasn't been tried.

## Foundation validation, 2026-12-24

| Finding | Fix |
|---|---|
| `next dev` listened on every network interface, so anyone on the same Wi-Fi could reach it | Dev server binds to localhost |
| The readiness check read `DATABASE_URL` directly, skipping validation | Uses `getEnv()` |
| Production accepted a remote Postgres URL without TLS | Refused unless `sslmode=require` or `verify-full` |
| The embedded database was accepted on Vercel, where files don't last | Refused when `VERCEL` is set |
| Two processes opening `.data/` together: one fails to start | Documented; tests use in-memory databases |

Checked over a network connection (PGlite behind a Postgres socket): eight parallel requests, a database outage and automatic recovery. Not checked: Neon itself, TLS, Vercel.

**Open:** a Content-Security-Policy belongs with the Genie UI, once we know what it loads.
