# Roadmap

Deadline: **Sunday 27 December 2026, 23:59 IST.** A milestone is done when its check passes, not when its code exists.

| # | Milestone | Done when | Target |
|---|---|---|---|
| 0 | Foundation | Builds, tests pass, health works | Done |
| 1 | Schema, migrations, seed, search and menus | 120 restaurants and 3,000 dishes load; diet, allergen, ETA and closed rules tested | Done |
| 2 | Auth, eval token, carts, preview, orders | Isolation, replay, expiry, changed cart and concurrent placing all tested | 24 Dec. Eval token, judging mode, preview and placing done; sign-up, carts, tracking and cancelling left |
| 3 | MCP server, **first live deployment** | MCP Inspector completes an order on the public URL | 25 Dec |
| 4 | Genie chat, cart panel, tool trace (G1) | "make it two" and "swap it for something less spicy" work live | 25–26 Dec |
| 5 | Evals and fixes | 25+ intents run by script; one failure documented with its fix | 26 Dec |
| 6 | G3 tracking, G2 memory, one bonus, final docs | Fresh clone works from the README; live checks pass | 27 Dec |

**Minimum we can submit:** milestones 1–5. If time runs short, cut 6 from the right.

**What could set us apart**

1. A test suite that attacks our own MCP server with reworded injections, stolen confirmation ids and races.
2. An honest eval report, including failures.
3. Refusals that help: "contains peanut" plus a safe alternative.
4. Hinglish as the bonus: it reuses the agent and can be measured with the same evals.
