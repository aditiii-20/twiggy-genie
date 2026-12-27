# Decision log

Newest last. **Accepted** means it is in the code.

| # | Decision | Alternatives | Why | Status |
|---|---|---|---|---|
| 1 | One Next.js app | Separate API, MCP and web services | One deploy, shared types, less to break in four days | Accepted |
| 2 | Postgres everywhere: PGlite locally, Neon live | Docker Postgres, SQLite, MongoDB | Same SQL dialect in tests and production, nothing to install | Accepted |
| 3 | Rules in domain services | Rules in the prompt, or in each MCP handler | Hidden tests bypass Genie; two doors must not mean two copies | Accepted |
| 4 | Genie reaches commerce through `/mcp` like any client | Call services directly | The brief asks for the same tools, and our evals then test the real path | Accepted |
| 5 | Order status computed from elapsed time | Cron, queue, worker | Nothing runs between requests on Vercel; it is also deterministic to test | Accepted |
| 6 | MCP SDK v2 | v1 | v2 is the stable line, stateless per request, and still serves older clients by default | Accepted |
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

## Milestone 1: catalogue, 2026-12-24

| Decision | Alternatives | Why |
|---|---|---|
| Allergens in a join table with foreign keys | Text array on the dish | The database refuses a misspelt allergen |
| A separate `allergens_declared` flag, default false | Treat "no rows" as "none" | Otherwise a failed import would look like a dish that is safe for everyone |
| An untracked allergen (sesame) returns nothing, with a notice | Ignore it, or return an error | Ignoring is dangerous; the notice lets the agent explain why |
| Unknown search parameters are an error | Ignore them, as most APIs do | `alergens=peanut` must not become a search without the allergy |
| Load in one transaction, read everything back, compare | Trust the insert count | Counts can't see a wrong value |
| An invalid row stops the whole load | Skip bad rows | A quietly missing dish is harder to notice than a failed load |
| Word matching with `ILIKE` | Full-text or vector search | 3,000 short names; about 10 ms per search |

**How the tests can be trusted.** The expected results come from a second, plain JavaScript version of the rules, run over the raw files (`tests/integration/support.ts`). Five faults were then put in on purpose: ignoring undeclared allergens, ignoring untracked allergens, ignoring the jain flag, a price limit off by one, and wrong midnight hours. The tests caught all five.

**Problems found**

- `drizzle-kit` depends on an old `esbuild` with a published advisory. An npm `override` moves it to a fixed version; `npm audit` reports nothing.
- A test assumed Pune sells paneer biryani. It doesn't, which is how the city and cuisine gap was found.

## Restaurant availability, 2026-12-24

**Decision:** a restaurant takes orders only if `is_open` is true and the time is inside its own hours. We considered `is_open` alone, because every restaurant is closed from 02:00 to 10:00 and a hidden test run then can't order. The hours are part of the data we were given, so ignoring them would accept orders nobody can cook.

| Choice | Why |
|---|---|
| Time zone on the city, applied by Postgres | Correct wherever the server runs, including daylight saving. A city without a known zone stops the load |
| `closed_days`, empty by default | The dataset has no closing days and we don't invent any. Reloading the dataset leaves this column alone |
| Closed days follow the shift, not the calendar | At 01:00 on Tuesday, an evening restaurant is still serving Monday's shift |
| A reason, not just yes or no | The agent can say "opens at 18:00" |
| `requireTakingOrders` exists before ordering does | Preview and place can't end up with their own versions |

**Tested:** all 120 restaurants, on and one second before every half hour of a week, in three time zones, against a second implementation built on JavaScript's `Intl`. One of the weeks has a daylight-saving change.

**Problems found**

- The generated migration added a required column with no value, which fails on a database that already has cities. Edited by hand, then run on a loaded database.
- The first load after the change was rolled back: the read-back check saw `closed_days` as a difference from the dataset. The check was right to stop; the reader now compares only the dataset's own fields.

## Judging mode, 2026-12-24

**Problem:** all restaurants are closed from 02:00 to 10:00, and judges may test then.

| Considered | Verdict |
|---|---|
| Waive hours for every `/api/eval/token` user | Rejected. The endpoint is public, so this is a public bypass |
| An environment switch that turns hours off | Rejected. It would change the rules for customers too |
| Pretend it is lunchtime for judges | Rejected. It would also distort expiry times and order records |
| Accept a token from a judge user list | Rejected. More to manage than one key, for the same effect |
| **A secret key, exchanged for a marked token** | Chosen. Off unless configured, and revocable at once |

- **Only time is waived.** `is_open: false` still blocks, because the brief scores the closed-restaurant rule.
- **A wrong key is an error,** not a quiet customer token. A judge with a typo would otherwise see closed restaurants and blame the app.
- **The key travels in a header,** because URLs end up in logs.
- **Preview and placing were built now,** ahead of carts, because "a judge can complete an order" can't be proved without them. Both take a list of dishes; a cart will supply that list later.

**Limit we accept:** the brief's own automated tests send no key, so they get customer rules.

**Tested by breaking it.** Six holes were planted: any key accepted, everyone a judge, key rotation ignored, `is_open` overridden, safety skipped for judges, and confirmations usable by others. The tests caught all six.

## Milestone 2: accounts, carts and orders, 2026-12-24

| Decision | Alternatives | Why |
|---|---|---|
| Our own sessions with Node's `scrypt` | An auth provider or library | Two token kinds and one password function. No new dependency |
| Assistants' tokens can't open `/api/me` | One kind of token for everything | A tricked assistant could remove an allergy, and then every other check would pass |
| Repeating `place_order` returns the first order | An error, as we had until today | After a timeout the caller needs the order, not a puzzle |
| Confirmation id as the idempotency key | An `Idempotency-Key` header | The brief already requires the id, and MCP tools have no headers of their own |
| Ordering empties the cart | Leave it | Otherwise two previews of one cart become two orders |
| Lock the cart row | Serializable transactions with retries | One lock is easier to explain and needs no retry loop |
| Step times saved at the start | A worker, or a cron job | Vercel has no long-running process |
| Rate limits in Postgres | Redis | One small statement, and nothing else needs Redis |
| Wrong password and unknown email look alike, in text and in time | A helpful message | It would tell an attacker who has an account |

**Changed on purpose:** `POST /api/orders/preview` took a list of dishes. It now previews the cart and takes no body.

**Problems found**

- The embedded database runs one transaction at a time, so passing concurrency tests there proves nothing. The integration tests now also run on a real Postgres 17, locally once and in CI on every push. Removing the lock makes them fail there.
- The generated migration couldn't upgrade a database with existing orders. It is edited by hand, and was tested on one.
- The flood test for the rate limiter blocked the tests after it, because they turn the clock back. Counters are now cleared between tests.

**Tested by breaking it.** Ten faults: no lock, cart not emptied, changed cart accepted, address change ignored, late cancelling, other people's orders visible, token kinds mixed, assistants editing the profile, no origin check, no login limit. All ten were caught.

**Known limits**

- No email service, so no address verification and no password reset.
- Signing up with a taken email says so. The limit of 10 sign-ups an hour per address slows down anyone collecting them.
- Ten wrong passwords lock that email's login for up to 10 minutes, so a stranger could annoy someone that way. Existing sessions keep working.

## Milestone 3: MCP server, 2026-12-24

| Decision | Alternatives | Why |
|---|---|---|
| Official SDK v2, `createMcpHandler` | SDK 1.x, or writing the protocol ourselves | Works with our `fetch`-style routes directly, and serves old and new clients from one definition |
| Stateless, a new server per request | Sessions in memory | Serverless instances share no memory. It also means one person's server object can't be reused for another |
| Tools call the domain services | Tools call our REST API over HTTP | Same rules either way, with one less network hop and one less login |
| Descriptions never returned | Return them, marked as untrusted | A mark is only a request to the model |
| Our own argument check, after the SDK's | The SDK's check | The SDK answers in free text. Now every tool error is JSON with a code |
| Error details as text, not structured content | Structured errors | Some clients reject a reply whose structured content doesn't match the output schema, and would lose the message |
| `snake_case` for arguments and answers | camelCase, as in REST | It matches the brief's tool names and dataset fields, which models see first |
| Search returns the 3 best dishes per restaurant | Restaurants only | Saves the assistant a `get_menu` call for each restaurant |
| No OAuth | An OAuth server | The brief asks for a bearer token per user, and three days remain |

**Problems found**

- The SDK sends an unexpected error's own message to the client. A database error would have shown its host name. Every tool now catches errors first, and a test checks it.
- MCP Inspector warned that a nullable address was written in a form some assistants reject. Rewritten, with a test.
- One planted fault was caught by the wrong test, because the fault itself was broken. It was planted again properly.

**Tested with real clients:** the official v2 client in both protocol versions (in the test suite), and by hand against a production build, SDK 1.32 and MCP Inspector 2.20.

**Tested by breaking it.** Seven faults: the first user reused for everyone, internal errors shown, origin ignored, unknown arguments accepted, a request replacing the profile's allergies, high-value orders confirmed automatically, and descriptions exposed. All seven were caught.

## Production audit, 2026-12-24

Tested as it will run: a production build with Vercel's flag, two instances, and PostgreSQL 18 over TLS.

| Found | Changed |
|---|---|
| Neon has no region in India, and Vercel would have put us in Washington | `vercel.json` puts the site in Singapore, beside the database |
| Idle connections aren't closed when Vercel pauses an instance | `attachDatabasePool`, and a 5-second idle limit |
| `/mcp` and searches had no rate limit | 120 a minute per person, or per address when signed out |
| No Content-Security-Policy | Added, with a Permissions-Policy |
| The caller's address was read from a header Vercel's docs don't promise to protect | Reads `x-forwarded-for`, which they say is overwritten |
| `db:setup` didn't say which database it was changing | Prints the host first |
| CI used PostgreSQL 17 and Node 22; production will use 18 and 26 | CI tests 18, and both Node versions |

**Migrations:** databases were created by two older commits, one with 200 users and orders, and then upgraded. Every row was unchanged, and the schema was identical to a new one. A migration made to fail half way left no trace.

**A wrong guess, kept for the record:** one test took 62 seconds on a real server. We blamed the distance to the database and ran its queries together; nothing changed. Measuring showed 2 ms per query: the test itself was building 240,000 date formatters.

**Accepted:** a request at the very moment the database restarts can fail once. Retrying automatically could repeat a write that had worked, and every important call is already safe to repeat.

## The judging window, 2026-12-24

**Problem:** judging mode needs a key, and the brief's automated tests don't send one. A test run between 02:00 and 10:00 would have failed every order.

**Decision:** `EVAL_HOURS_WAIVED_UNTIL` opens the hours to accounts from `/api/eval/token` until a set moment.

This relaxes an earlier decision, "no public bypass", on purpose: that endpoint is public, so during the window anyone can place a test order at night. We accept it because those accounts exist only for testing, their orders are marked as tests, and registered customers are untouched.

| Choice | Why |
|---|---|
| An end date, not on/off | A switch gets forgotten |
| At most 31 days | A typo in the year can't open it for good |
| A wrong value stops the site from being ready | Better noticed while deploying than during judging |
| Compared on every request | It ends on time without a redeploy, also for tokens already issued |
| `is_open: false` still refuses everyone | That is the closing rule the dataset itself states |

**Tested by breaking it:** applying it to everyone, and never ending it. Both were caught.

## Milestone 4: Genie, 2026-12-24

| Decision | Alternatives | Why |
|---|---|---|
| `place_order` is missing until code sees a yes | Tell the model to wait, in the prompt | A prompt is a request. A tool that isn't there can't be called |
| A yes is a short list of words, and any unknown word makes it a no | Ask a model whether it was a yes | It can't be talked round. The cost of a mistake is one extra question |
| After a yes, the first step is forced to be the order | Let the model decide | A yes always orders, also on a weaker model |
| Genie uses our MCP server in the same process | Over HTTP with a token | The same tools, with no token to keep safe and no network hop |
| Three Gemini models in a row | One model | On the free tier we saw 429, 503 and silence within one hour |
| The preview card is drawn from the tool's answer | From the model's text | The person says yes to real numbers |
| A one-click demo | Sign-up only | A visitor can try it in seconds. Demo people follow opening hours, like everybody |

**Problems found**

- Our helper returned the result of `scrollIntoView` from a React effect. New browsers return a promise there, and the page crashed on its first real use.
- An empty message list crashed the check for long messages and gave a 500. A test caught it.
- A weaker model answered English in Hinglish, because the prompt mentioned Hinglish as an example. The rule now stands alone, at the end.
- The preview card said "Pay on delivery". Nobody had decided that. Removed.

**Tested against a model that misbehaves.** The tests use a scripted model that tries to order without a yes, order in the same breath as the preview, order somebody else's cart, and drop an allergy. None of it works.

## Milestone 5: evals, 2026-12-24

The story of the runs, and what failed, is in [evals/README.md](../evals/README.md).

| Decision | Alternatives | Why |
|---|---|---|
| Grade by code, from the server's state | Ask a second model to judge | Repeatable, free, and it can't be charmed by a confident answer |
| Grade against the raw data files | Against our own database or rules | A mistake in our rules would otherwise pass its own exam |
| All 40 requests | The 25 the brief asks for | The other 15 cost ten minutes |
| Tell Genie what is on offer | A stricter prompt; another search tool | It already had the instruction and the tool. It lacked the fact |
| Publish the lower score too | Only the final one | The first grader was wrong, and that is the useful part |

**A trap we fell into:** a high score. It took reading the passing conversations to see that the grader had a hole.

## Extras, 2026-12-25

| Decision | Alternatives | Why |
|---|---|---|
| The browser's own speech | A paid speech service | Free, no key, no audio on our server. It doesn't work in every browser, so typing always does |
| Speak an answer only when the question was spoken | Always, or a switch | Nobody wants a website that talks unasked |
| Hindi words in the list of what counts as a yes | Translate first | Speech recognition returns "हाँ, कर दो". A translation step would put a model in front of the gate |
| Server-Sent Events that sleep until the next change | Polling every 10 seconds, as before; WebSockets | Instant, and five database questions per order where polling asked hundreds |
| Status messages are shown in the chat but never sent to the model | Add them to the conversation | They would come between a preview and its yes, and break the check |
| Demo orders move 6 times faster, and the page says so | Real time for all; fast for all | A visitor won't wait 30 minutes. For test accounts, less time to cancel could fail a judge's test |
| Past orders go into the instructions | A new MCP tool | Five short lines. The tool list stays the one in the brief, plus `update_cart` |

**Problems found**

- Asked for "my usual", Genie invented a restaurant id. Our tool refused it, because the dish wasn't on that menu. Genie now gets the real id.
- Moving to another city kept the old address, so an order in Hyderabad was headed for Bengaluru. A new city now needs a new address on the page too.
- The new buttons squeezed the message box on phones. It has its own row there.

- Every successful chat and tracking stream also logged an error, "Value is not JSON serializable". The reply was fine, so no test saw it. We found it in the live log while looking for something else. A test now fails if a healthy stream logs an error.
- The model we preferred was the least reliable one. In the third eval run it failed 17 times and answered once, so it now comes last. See [the evals](../evals/README.md#what-happened).

**Not tested:** a real microphone. The page was tested with a simulated one that sends words through the same code.

## A new look, 2026-12-26

The first design worked, but it was plain and didn't make anyone hungry. It was replaced the evening before submission, without changing a rule, a tool or an endpoint.

| Decision | Alternatives | Why |
|---|---|---|
| The feel of a food delivery app: orange, round dishes, restaurant cards | Our first design; a copy of a known app | People already know how to use it. The name, logo, pictures, words and code are ours |
| Real food photos from Wikimedia Commons, credited on `/credits` | Food drawn in code (built first); photos from Swiggy or Zomato; generated images | The drawings looked vague, so they were replaced after seeing them. These photos have open licences. A delivery app's photos belong to someone else |
| The 44 photos are small files in the repo (1.3 MB) | Loading them from Wikimedia | They still show if the other site is down, and the security policy keeps allowing only our own images |
| Dishes on the start page come from the server | A fixed list | Only what is open now and safe for this person. A fixed list would offer dosa in Delhi, where nobody sells it |
| "Pick this" on a restaurant card writes a chat message | Adding to the cart directly | One way to order, with the same checks |
| Jokes in headings only | Jokes everywhere | Allergy warnings, totals and errors have to be plain |

**Problems found**

- Hidden text for screen readers escaped the scrolling chat and gave the whole page a second scrollbar.
- The front page, designed by Claude, offered the same ten dishes to every visitor. In Bengaluru, the first city in the list, three of them aren't sold, so Genie answered "unavailable" to a dish the page had just suggested. The project owner found it by using the site. The front page now asks the server (`GET /api/on-offer`) for the same list Genie reads, and a test checks that every dish offered can be found.
- When the two reliable models were resting after a failure, Genie tried only the third and then gave up. Resting models are now tried last instead of never, and all of them get a second round after 2.5 seconds. The evals haven't been repeated since.
- If the model failed after an order went through, the error still said "Nothing was ordered". It now says that the order is placed.
- "Try again" sends the same message again only if nothing had finished. If a dish was already added, it asks Genie to go on, so nothing is added twice.
