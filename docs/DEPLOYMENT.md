# Deployment

GitHub → Vercel, with a Neon Postgres database. The order matters: **the database is ready before the site exists.**

## Environment variables

Set these in Vercel for **Production only**, marked *Sensitive*. Preview deployments then have no database, so they can't touch real data.

| Name | Required | Value |
|---|---|---|
| `DATABASE_URL` | Yes | Neon's **pooled** address (its host contains `-pooler`), ending in `?sslmode=verify-full` |
| `JUDGE_KEY` | Only for judging mode | 32 or more random characters. Not set means judging mode doesn't exist |
| `GOOGLE_GENERATIVE_AI_API_KEY` | For Genie | A Gemini key, marked *Secret*. Without it the chat says it is unavailable |
| `GENIE_MODELS` | No | Models in the order to try them |
| `EVAL_HOURS_WAIVED_UNTIL` | For the judging period | The end of judging, for example `2027-01-15T23:59:00+05:30`. At most 31 days ahead. Lets test accounts order at any hour; see the [README](../README.md#the-judging-window) |
| `ORDER_SIMULATION_SPEED` | No | 1 (default) to 60. Above 1 there is less time to cancel an order |

Don't set `NODE_ENV` or `VERCEL`: the platform does. A bad value doesn't crash the site: `/api/health/ready` answers `503`, and the log names the variable without its value.

**Never put the production address in `.env.local`.** Your local server would then change real data.

## Vercel settings

| Setting | Value | Why |
|---|---|---|
| Framework, build command | Detected (Next.js, `next build`) | The build needs no secrets and no database |
| Region | `sin1`, Singapore, from `vercel.json` | Neon has no region in India. An order makes 17 database round trips, so the site must be next to the database, not next to the user |
| Node.js | 26, chosen by Vercel from `engines` | CI tests 22 and 26 |
| Deployment protection | Standard | The production address must be public, or judges see a login page |

## First deployment

1. **Neon:** create a project with PostgreSQL 18 in **AWS Asia Pacific (Singapore)**. The region can't be changed later.
2. **Create the tables and load the menu.** In PowerShell, from this folder. Paste the **direct** address (without `-pooler`) when asked:

   ```powershell
   $env:DATABASE_URL = (Read-Host "Direct Neon address") -replace "sslmode=require", "sslmode=verify-full"
   npm.cmd run db:setup
   Remove-Item Env:DATABASE_URL
   ```

   Check that the `Target:` line names Neon. (`npm.cmd` because Windows may block the `npm` script.) It must end with `Loaded and verified 120 restaurants, 3000 dishes, 3133 allergen tags.`
3. **Judge key:** `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))" | Set-Clipboard`. Keep it in a password manager.
4. **GitHub:** push, and wait for CI to pass.
5. **Vercel:** import the repository, add the variables **before** the first deploy, then deploy.
6. **Check it from outside:**

   ```powershell
   npm run check:live -- https://YOUR-SITE.vercel.app
   ```

   It tries health, headers, access rules and all nine MCP tools, and places and cancels one test order. Outside opening hours it can order only during a judging window, or with `JUDGE_KEY` set in that terminal.

## Later changes to the database

- `npm run db:setup` is safe to repeat. It applies only new migrations and never touches users, carts or orders.
- All pending migrations run in one transaction: if one fails, nothing changes.
- Migrate **before** deploying code that needs it. Run it from one place at a time.
- Make a Neon branch first: it is an instant copy to go back to. Migrations have no "undo".
- Read each generated file in `drizzle/` before running it. Adding is safe. Dropping or renaming would break the version that is still live.

## If something goes wrong

| Sign | Do |
|---|---|
| `ENOTFOUND` for a `neon.tech` address | Your network's DNS refuses it, as some mobile networks do. Use another network |
| Genie says it is very busy | Every model failed. Look for `genie.model_failed` in the logs; `429` means the free quota is used up |
| A bad release | Vercel → Deployments → promote the previous one |
| `/api/health/ready` is `503` | Read `health.database_unavailable` in the logs |
| Judging runs longer than planned | Set a later `EVAL_HOURS_WAIVED_UNTIL` and redeploy |
| Test orders are being abused | Remove `EVAL_HOURS_WAIVED_UNTIL` and redeploy |
| The judge key leaked | Change `JUDGE_KEY` and redeploy. Judging tokens already issued stop working |
| The database password leaked | Reset it in Neon, update `DATABASE_URL`, redeploy |

The free Neon database sleeps after 5 idle minutes, so the first request afterwards takes a little longer. If the database restarts, requests at that exact moment can fail once. Repeating them is safe, including `place_order`.
