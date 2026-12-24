# Roadmap

Deadline: **26 December 2026, 23:59 IST** ([official rules](https://acciojob.com/aiopen/rules)). The contest home page says 27; we plan for the earlier date. A milestone is done when its check passes, not when its code exists.

| # | Milestone | Done when | Target |
|---|---|---|---|
| 0 | Foundation | Builds, tests pass, health works | Done |
| 1 | Schema, migrations, seed, search and menus | 120 restaurants and 3,000 dishes load; diet, allergen, ETA and closed rules tested | Done |
| 2 | Auth, eval token, carts, preview, orders | Isolation, replay, expiry, changed cart and concurrent placing all tested | Done |
| 3 | MCP server, **first live deployment** | MCP Inspector completes an order on the public URL | Done |
| 4 | Genie chat, cart panel, tool trace (G1) | "make it two" and "swap it for something less spicy" work live | Built and tested locally; live after the next deploy |
| 5 | Evals and fixes | 25+ intents run by script; one failure documented with its fix | Done: 40 of 40 |
| 6 | G3 tracking, G2 memory, bonus features, final docs | Fresh clone works from the README; live checks pass | Built: memory, pushed tracking, voice, Hinglish, time of day. Not built: group orders, weather |

**Minimum we can submit:** milestones 1–5. If time runs short, cut 6 from the right.

**What could set us apart**

1. A test suite that attacks our own MCP server with reworded injections, stolen confirmation ids and races.
2. An honest eval report, including failures.
3. Refusals that help: "contains peanut" plus a safe alternative.
4. Hinglish as the bonus: it reuses the agent and can be measured with the same evals.
