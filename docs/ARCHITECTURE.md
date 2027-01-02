# Architecture

## Overview

```mermaid
flowchart TB
    browser["<b>Browser</b><br/>Angular app"]
    worker["<b>Cloudflare Worker</b><br/>site files, /api, cron"]
    db[("<b>Supabase</b><br/>Auth + Postgres with RLS")]
    jobs["<b>GitHub Actions</b><br/>Python jobs"]
    kite["Zerodha Kite,<br/>INDmoney"]
    sources["Price and NAV sources,<br/>CAMS, Gmail"]
    backup[("Private backup repo")]

    browser <-->|"1 · your data"| db
    browser -->|"2 · site and /api"| worker
    worker -->|"3 · check session"| db
    worker -->|"4 · read holdings"| kite
    worker -->|"5 · start jobs"| jobs
    jobs -->|"6 · fetch"| sources
    jobs <-->|"7 · read and write"| db
    jobs -->|"8 · weekly backup"| backup
```

| # | What happens | Access used |
|---|---|---|
| 1 | The app reads and writes your data directly | Anon (publishable) key and your sign-in; RLS limits rows to the owner |
| 2 | The Worker serves the static site and answers `/api/*` (Run now, Kite, INDmoney, CAMS) | Your session token on `/api/*` |
| 3 | The Worker checks your session and calls SQL functions, such as the Run now lock | Your session token |
| 4 | Sync from Kite and Sync from INDmoney read holdings on demand | Your session token; Kite API keys (Settings › Connections); INDmoney codes or a token you enter each time |
| 5 | Cron Triggers, Run now and Sync from CAMS start workflows | `GITHUB_TOKEN` (Worker secret) |
| 6 | Jobs fetch from AMFI, NPS Trust, NSE, Yahoo, Frankfurter and SBI rates; the CAMS job uses CAMS and Gmail | Public sources; CAMS and Gmail credentials (Settings › Connections) |
| 7 | Jobs save market data, XIRR, snapshots and CAMS previews | Service role key (server side only) |
| 8 | The Backup job commits an encrypted file every week | Deploy key for that repo only |

There is no custom data backend. The browser talks to Supabase directly using the anon key; Row Level Security (RLS) ensures only the signed-in owner can read or write their rows. Jobs that need to write shared market data (NAVs, prices, FX) run in GitHub Actions with the service role key.

## Repo layout
```
web/
  src/app/
    core/        auth/ (session, guards, app lock), data/ (Supabase client and services), calc/ (pure
                 functions + tests), pwa/ (update banner service), theme/ (Optimus UI preset), db.types.ts
    features/    one folder per page: overview, mutual-funds, sip-redemptions, stocks, dividends, equity
                 (RSU/ESOP and ESPP), schedule-fa, savings, fd, pf, ppf, nps, insurance, expenses, cards, settings;
                 plus login, lock and welcome
    shared/      ui/ (DataTable, dialogs, stat cards, chart, …), layout/ (shell, nav), format/ (money,
                 privacy, csv, sort, validation)
  worker/        Cloudflare Worker: index.ts (routes), jobs.ts (Run now), schedule.ts (Cron Triggers),
                 kite.ts, indmoney.ts, cams.ts, session.ts, http.ts, with their tests and tsconfig
  e2e/           Playwright specs (mobile, desktop, iPhone WebKit; accessibility.spec.ts runs axe)
  scripts/       build and local-dev helpers: set-env, write-headers (CSP), local-stack/-user/-seed,
                 make-icons, check-bundle-secrets
  public/        manifest, icons, robots.txt
  ngsw-config.json, wrangler.jsonc (Cloudflare Workers static assets and cron times)
scripts/
  jobs/          fetch_nav, fetch_nps_nav, compute_xirr, fetch_prices, fetch_fa_data, snapshot, backup,
                 keepalive; providers.py holds the price sources
  tools/         run by hand: import_cas, restore, run_prod, run_local, sync_prod_to_local,
                 backfill_mf_invested, clean_caches; cams/ holds the CAMS sync job and server CLI
  lib/           supabase_rest (REST client), jobs (run_job, job_runs), http, archive, calc, mf_cost, xirr
  tests/         pytest (RLS, upserts, jobs, parsers, formula parity, restore)
supabase/        migrations/ (0001_init.sql, …), templates/magic_link.html, config.toml (local stack)
.github/
  actions/       e2e-stack, install-age
  workflows/     ci, _run-job (shared), nav, prices, schedule-fa, snapshot, backup, keepalive, cams,
                 cams-cleanup
docs/
renovate.json    dependency updates (Renovate app)
sonar-project.properties  SonarQube Cloud analysis (run by ci.yml, report only)
```

## Data flow
1. **Holdings** (units, invested, quantity, balances) are entered by the owner (through the UI, or loaded by the owner directly into Supabase). Mutual-fund holdings may also be reconciled from a CAMS CAS import. The local CLI parses the PDF on the owner's machine; the CAMS sync job parses it on a temporary GitHub Actions runner (or the owner's server). Only resulting rows are sent to Supabase. Stored in owner tables.
2. **Mutual-fund transactions** are retained in an owner-RLS ledger; the local CLI upserts by a deterministic source key. A database trigger preserves each transaction’s portfolio assignment. The importer updates matching statement positions' units and reported cost but does not touch holdings absent from the statement. The app allows manual holding edits, which are replaced on a later matching import.
3. **Foreign equity** uses separate trade, wallet and quantity-adjustment tables. Trade and adjustment writes reconcile the stored `foreign_holdings` rows in the same transaction. The browser parses CSVs and previews changes through an owner-scoped database function. Stocks, Overview and jobs read `v_stock_positions` and `v_foreign_wallet_balances`. [Foreign equity data model](DATA_MODEL.md#foreign-equity)
4. **Market data** (latest NAV, latest stock price, USD/INR) is written by jobs through SQL functions into small "latest only" tables that any signed-in user can read (they hold no personal data and keep no history; each row stores the latest and the previous value so "today's change" works).
5. **Valuation** is computed from holdings joined to the latest market data, via SQL views ([list](DATA_MODEL.md)) and pure TypeScript functions for totals, scoped to the selected portfolio or all portfolios.
6. **Portfolios** are labels under the one owner login (for example Me, Wife). There are no per-portfolio logins.
7. **Snapshots** store one row per active portfolio per day. [SnapshotsService](../web/src/app/core/data/snapshots.service.ts) reads 500 rows at a time ordered by snapshot date and portfolio ID, then publishes the complete result. This avoids truncating long histories at the API row limit. A failed page reports a history error independently of current balances. Overview and Savings use [dailyHistory](../web/src/app/core/calc/history.ts) to sum the selected portfolios by date within the chosen range. Overview calculates [net worth and period change](DATA_MODEL.md#overview-calculations). Savings uses the saved daily balances, including zero and negative values.
8. **Daily contributors** joins employee lots to owner-scoped securities by security ID and to existing stock quotes by market and symbol. Both the lightweight lot refresh and full equity ledger refresh update the security list. The dashboard calculations combine matching holdings within each asset type and rank by absolute INR change.

## Frontend design
- Standalone Angular components, signals, OnPush, lazy-loaded routes per feature.
- The Supabase client (`core/data/supabase.client.ts`) is built from Supabase's `@supabase/auth-js` and `@supabase/postgrest-js` with the same settings `createClient` would use (session storage key, PKCE, token on every request). The full `supabase-js` also bundles realtime, storage and functions clients the app never uses (~120 kB in the first download), so it is not installed; add it back only if one of those is needed.
- Data services in `core/data/` wrap the client and expose signals (`loading`, `error`, `loaded`): `HoldingsService` loads funds, stocks, savings and the latest NAVs, prices and USD/INR together (a few dozen rows, shared by every page so totals always agree); `EquityService` pages through the ledger and reads valuation from security-invoker views. `MfTransactionsService` pages through the transaction ledger; `CardsService` loads cards and bills; `SnapshotsService` the daily history; `MarketService` manual price overrides and job runs; `ExportService` the JSON export. The remaining areas (dividends, PF, PPF, NPS, FD, insurance, expenses, foreign equity, Schedule FA, Kite and CAMS) each have their own service. Services re-query when `RefreshService.tick` changes (the top bar Refresh button) and call `markUpdated()` for the "Updated" time.
- Auth: `core/auth/AuthService` holds the session as signals. Sign-in is an email magic link using the PKCE flow (`shouldCreateUser: false`); the same email carries a 6 to 10 digit code (the project's OTP length) (`verifyOtp`, type `email`) for the app installed on an iPhone home screen, which has its own storage, so a link that opens in Safari would sign in Safari instead; auth-js persists the session in localStorage and refreshes the token, and a failed refresh (SIGNED_OUT) returns to `/login`. `authGuard` protects every app route and strips the used `?code=` from the URL; `guestGuard` keeps signed-in users off the login page. Sign-out is global (revokes all sessions).
- App lock: `core/auth/AppLockService` decides when the app is locked and `features/lock/LockScreen`, mounted once in `App`, covers it. State lives in three localStorage keys shared by the browser's tabs:
  - `pt.lock`: user id, PIN hash with its salt and iterations, idle minutes, wrong PINs in a row, WebAuthn credential id, and whether Forgot PIN was chosen.
  - `pt.lock.locked`: present while locked, so a reload stays locked.
  - `pt.lock.active`: time of the last activity. It is compared with the clock on every check, because timers stop while a phone sleeps.

  `storage` events carry a lock or unlock to other tabs. `authGuard` waits for `whenUnlocked()` before opening a page. Only a real `SIGNED_OUT` event clears the locked state; a session that cannot be read offline keeps it. `PlatformVerifier` wraps WebAuthn for Face ID and fingerprint. See [App lock](SECURITY.md#app-lock) for what it does and does not protect.
- Portfolio scope: `core/data/PortfolioService` exposes `scope()` (null = All) and `scopeIds()`; the choice is saved in `settings` (key `portfolio_scope`) so it follows the owner across devices.
- Calculation functions are pure and unit tested; components only render. They live in `core/calc/`: `common.ts` (valuation, totals, portfolio scope, dates, staleness), `mf.ts`, `stocks.ts` (INR/USD), `equity.ts`, `savings.ts`, `cards.ts` (due dates, bill status, dues, next due, creating a month's bills), and one or more files per remaining area (for example `mf-realized.ts`, `espp.ts`, `expenses.ts`, `insurance.ts`, `schedule-fa.ts`, `xirr.ts`). Each takes plain rows plus the portfolio ids in scope (`PortfolioService.scopeIds()`), so one function serves a single portfolio, All, and the per-portfolio rows of the Overview table. The browser computes bill status with its local date, so it can differ from `v_card_bills` (database date, UTC) for a few hours around midnight; the UI uses the TypeScript status. `npm run test:coverage` enforces at least 90% coverage of `core/calc` in CI.
- Responsive shell: `Shell` chooses sidebar vs bottom nav using CSS (media queries) and a `BreakpointService` (signal) for behaviour differences such as table vs card list.
- Theming: Optimus UI Aura preset, dark mode via `.app-dark` class on `<html>`.
- Privacy mode: `shared/format/privacy.ts` holds one signal; `formatMoney` returns •••• while it is on, so every amount (pipe, tables, cards, chart tooltips, aria labels) follows. The `money` pipe is impure so it re-runs on toggle.
- PWA: `@angular/service-worker` (production build only, `ngsw-config.json`) prefetches the app's own files so it opens offline and installs on iOS and Android (`public/manifest.webmanifest`, icons from `scripts/make-icons.mjs`). There are no data groups, so Supabase responses are never cached. `core/pwa/AppUpdateService` (started from an app initializer in `app.config.ts` with `start()`, so it never misses the worker's "ready" message) checks for a new deploy on manual Refresh, at startup, on returning to the app and every 30 minutes while visible, and the root component shows a Reload banner once it is downloaded.
- Overview and Savings render history through the shared [LineChart](../web/src/app/shared/ui/line-chart.ts). Each page supplies the points, date range controls and caption. The chart provides date and value tooltips and an accessible name with the first and last dates and amounts. Overview uses CSS for contribution bars and the interactive allocation ring. NPS retains the shared segmented allocation bar.
- Tables: feature pages use the shared `DataTable` wrapper around Optimus UI Table, so the table implementation can be swapped in one place.

## Jobs
| Job | Schedule | Writes | Notes |
|---|---|---|---|
| fetch_nav (`nav.yml`) | daily 23:37 and 08:17 IST (Cloudflare Cron Trigger) | `mf_nav_latest` via `upsert_mf_nav` | AMFI `NAVAll.txt` (https://portal.amfiindia.com/spages/NAVAll.txt; the old amfiindia.com URL redirects there). Only scheme codes in `mf_holdings`; no history; unmatched codes go in the JSON message. Also saves each fund's AMFI category heading |
| fetch_nps_nav (`nav.yml`, second job) | with fetch_nav | `nps_nav_latest` via `upsert_nps_nav` | NPS Trust's latest-NAV export (https://npstrust.org.in/nav-report-excel, tab-separated, every scheme), falling back to Protean CRA's daily file (`https://www.npscra.proteantech.in/download/NAV_File_DDMMYYYY.zip`, looking back a week). Only scheme codes in `nps_holdings`; skips `is_manual` rows; runs independently of fetch_nav, so one failing does not stop the other |
| compute_xirr (`nav.yml`, third job) | after `fetch_nav` and `fetch_nps_nav` | `mf_xirr`, `nps_xirr` | Precomputes MF (`all`, `portfolio`, `position`) and NPS (`all`, `portfolio`, `account`) XIRR using `scripts/lib/xirr.py` for active portfolios after either NAV job succeeds |
| fetch_prices (`prices.yml`) | 19:13 IST Mon–Fri and 04:23 IST Tue–Sat, after the US close (Cloudflare Cron Trigger) | `stock_price_latest`, `fx_latest` via upsert functions | Only listed securities from stock holdings, open US trade positions, equity grants and ESPP wallets, keyed by market and symbol. USD/INR only when something is in USD; skips `is_manual` rows. Sources below |
| fetch_fa_data (`schedule-fa.yml`) | by hand only: Schedule FA › Fetch prices and rates | `fa_prices`, `fa_rates` | Every calendar year up to the last finished trading day, for US tickers in trades, grants and ESPP wallets. Fetches every year again on each run, so later splits are picked up. Prints counts only |
| snapshot (`snapshot.yml`) | right after the morning NAV run (`workflow_run`; fallback schedule 08:37 IST) | `portfolio_snapshots` | One row per active portfolio per day (IST date of the run), upsert on (owner, portfolio, date): a later run the same day replaces every value in that day's row (last run wins; hand edits are overwritten); formulas in `scripts/lib/calc.py` |
| backup (`backup.yml`) | Sundays 08:41 IST | a commit in the private repo `portfolio-tracker-backups` | All owner tables as JSON, encrypted with `age` in memory before writing. The job pushes the file itself, so a failed push is a failed run |
| keepalive (`keepalive.yml`) | Wednesdays 11:19 IST | none | One tiny select so the free project never pauses |
| CAMS sync (`cams.yml`) | on demand: Mutual funds › Sync from CAMS | `cams_syncs` | Requests and reads CAMS statements, then saves a preview. Never writes holdings. See CAMS below |

Schedules are written in IST (`timezone: Asia/Kolkata` on each cron) at odd minutes: GitHub delays, and under heavy load drops, scheduled runs, most of all at the start of the hour. A late or missing run can be started from Settings › Job runs › Run now.

Every job records one `job_runs` row (status, JSON summary or the error, start and finish time) and exits non-zero on failure, so GitHub emails the owner. The shared runner prunes results older than 72 hours whenever it records a run. Settings › Job runs shows the latest retained result for each job. All jobs are idempotent: re-running a day changes nothing or replaces that day's values. The NAV, price, Schedule FA, snapshot and keepalive workflows share `.github/workflows/_run-job.yml`; backup and CAMS have their own steps. All need the GitHub secrets `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`. Backup also needs `BACKUP_AGE_RECIPIENT` and `BACKUP_DEPLOY_KEY`, and CAMS the secrets of the `cams` environment ([full list](RUNBOOK.md#where-things-live)). Each can also be run by hand (`workflow_dispatch`).

**On-time starts (Cloudflare Cron Triggers):** GitHub's `schedule` runs often start 3–7 hours late, and some are dropped (seen on every workflow, 5–7 Nov 2026). So the Worker's `scheduled` handler (`web/worker/schedule.ts`) starts `nav.yml` and `prices.yml` with workflow_dispatch at the times above; GitHub runs a dispatched workflow within about a minute. The crons are in `web/wrangler.jsonc` `triggers.crons`, in UTC (IST − 5:30): `7 18 * * *` and `47 2 * * *` for NAVs, `43 13 * * MON-FRI` and `53 22 * * MON-FRI` for prices (4 of the 5 Cron Triggers Workers Free allows per account). They use the Worker's `GITHUB_TOKEN` and `GITHUB_REPO`, and skip the Run now lock. The GitHub schedules stay as a fallback: the jobs are idempotent, so a late second run is harmless. `snapshot.yml` runs when a NAV run completes, gated to runs finishing 06:00–11:59 IST, so the day's row is written right after the morning NAVs; backup and keepalive are not time-sensitive and keep their GitHub schedules. A failed dispatch shows in Workers Logs (`schedule: GitHub did not start …`).

**Run now (from the website):** Settings › Job runs has a Run now button for NAVs (`fetch_nav`; it dispatches `nav.yml`, which runs `fetch_nav`, `fetch_nps_nav`, and then `compute_xirr`) and prices (`fetch_prices`). It posts to the Worker at `/api/jobs/:job` (same origin, so the CSP is unchanged) with the owner's Supabase access token. The Worker (`web/worker/jobs.ts`):
1. Allows only `fetch_nav` → `nav.yml`, `fetch_prices` → `prices.yml` and `fetch_fa_data` → `schedule-fa.yml` (the Schedule FA page starts that one).
2. Calls `claim_job_trigger` through PostgREST with the anon key and the owner's token. A bad or expired token fails there (401), so this also checks the sign-in. The function takes the job's slot in `job_triggers` in one statement, or says when it frees up: a job can be triggered once every **30 minutes**. While locked the Worker answers 429 with `Retry-After`.
3. Dispatches the workflow on `main` with `GITHUB_TOKEN`. It answers 202 with the time the lock ends (and the run's link). If dispatch fails, it answers 502 with the lock expiry so Settings can show when the owner can retry.

The lock counts manual triggers only; scheduled runs do not take it. The workflows' `concurrency` group still queues a manual run behind a scheduled one. The app reads `job_triggers` to show "Available again at …", also for a run started from another device. Worker settings: `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GITHUB_REPO` (text) and `GITHUB_TOKEN` (secret), set in Cloudflare and kept across deploys (`keep_vars`).

**Kite (Sync from Kite):** Indian stocks › ⋯ › Sync from Kite reads Indian holdings from Zerodha's Kite Connect API. Kite gives an access token only after an interactive Zerodha login, which expires around 06:00 the next day, so the sync runs on demand. There is no scheduled job. The token exchange needs a checksum made with the Kite app's API secret, and Kite's API does not serve browsers, so the Worker (`web/worker/kite.ts`) handles it:
1. The app offers the portfolios that have a Zerodha connection. `POST /api/kite/login` takes the portfolio and returns the Zerodha login URL with `redirect_params` carrying a random `state`. The app keeps the state and the portfolio in `localStorage` for 15 minutes and goes to Zerodha. It is not `sessionStorage`, because a login started in the installed app can return in another browser window.
2. Zerodha redirects to `/stocks/kite-callback?request_token=…&status=success&state=…`. The callback page removes the token from the address bar, checks `status` and that the state matches this browser's pending login, which it removes, then posts the request token and the portfolio to `POST /api/kite/holdings`.
3. The Worker exchanges the token (`POST /session/token` with `checksum = sha256(api_key + request_token + api_secret)`, computed in the database by `kite_session_checksum`), reads `GET /portfolio/holdings`, and ends the Kite session at once (`DELETE /session/token`). It returns only symbol, exchange, ISIN, quantity, T1 quantity and average price.
4. The app maps them (`features/stocks/kite-holdings.ts`: quantity includes T1 shares, invested = quantity × average price, zero-share rows are skipped) and opens the same preview as the CSV import. Import writes through `import_indian_stocks` under RLS.

Every route first checks the caller's Supabase session against Supabase Auth (`/auth/v1/user`). No token or holding is stored server-side, and Kite market data is not used: prices still come from the Prices job. The API key and secret come from Settings › Connections (below). A Kite Connect app logs in only its own client, so each portfolio's Zerodha account needs its own app.

**INDmoney (Sync from INDmoney):** US stocks › ⋯ › Sync from INDmoney compares one INDmoney US account with one portfolio. Nothing is ever written at INDmoney. A portfolio without US trades can import the reviewed holdings; one with US trades can keep the sync beside them.
1. The owner types their MPIN and a 6-digit authenticator code. `POST /api/indmoney/sign-in` reads the portfolio's Client ID (`indmoney_accounts`) with the caller's token and exchanges the three for an access token at INDmoney's `/generate/token`. It is sent once and never retried, since a code works once and wrong tries lock the account. The owner can paste an access token instead. The browser keeps the token in the dialog's memory and sends it in the body of each request.
2. The Worker (`web/worker/indmoney.ts`) also offers `POST /api/indmoney/profile`, `/holdings` and `/wallet`. Each checks the caller's Supabase session, then makes one GET to the matching INDmoney route. The account number is cut to its last four digits. A holdings or wallet response with the wrong shape, or with any malformed row, is refused as a whole. The profile is only shown, so small differences in it are accepted: the live API sends `user_id` and one `status`, without the documented `accounts` list. A refusal logs the response's field names and types, never its values.
3. `IndmoneyService` reads holdings ten at a time, the API's limit. It stops with an error when an offset repeats or a page is incomplete, and waits as told when INDmoney limits requests (10 a minute per route). A partial list is never compared.
4. `core/calc/indmoney.ts` compares share counts to nine decimals with the tracker's positions, and the wallet's balances are shown beside the tracker's cash. An empty holdings or wallet list is reported as unknown, never as sold or as zero cash.

5. Importing calls `import_us_holdings` (migration `0062`), which saves the ticked holdings as `stock_holdings` rows with market `US`, deletes only the holdings marked Delete, and stores the trading cash as the wallet balance when it was read (`portfolios.us_cash`, migration `0063`), in one transaction. It answers 409 when the portfolio has any US trade. `write_foreign_ledger` in turn refuses trades and wallet entries until **Start fresh with a US ledger** removes those rows, so shares are never counted twice.
6. For a portfolio with US trades, **Save sync** calls `save_us_sync` (migration `0064`), which replaces the portfolio's latest sync in `us_syncs` and `us_sync_holdings`. `v_net_worth_positions` and `v_net_worth_wallets` then use the sync, so Overview and the snapshot job follow it. Trades, the ledger's previews and Schedule FA keep reading the trades. Deleting the `us_syncs` row returns the totals to them.

The comparison, import and saved sync have only been tested against stubs. The sign-in, INDmoney's paging (`next_offset`) and the meaning of its cash balances still need a check with a live account (PLAN.md, Phase 27).

**CAMS (Sync from CAMS):** `cams_syncs` is a queue with one latest-only row per portfolio. The job `tools.cams.sync` works through it. The app sends CAMS passwords only to save them, and never handles a PDF.
1. Mutual funds › ⋯ › Sync from CAMS posts to the Worker (`web/worker/cams.ts`): `POST /api/cams/sync`, `/api/cams/await` and `/api/cams/check` check the session, call the function below with the caller's token, then start `cams.yml` with `GITHUB_TOKEN` if the sync runs on GitHub. `request_cams_sync` queues a statement request for a portfolio, start date and runner. A portfolio can start one run every 30 minutes. `await_cams_statement` starts a sync for a statement the owner requests on the CAMS site by hand (`method` = `manual`): the row starts as `waiting`, so the job only looks for the email and never opens the CAMS site. Only a sync still in progress holds it back, for 15 minutes. `check_cams_sync` allows another look for the email after 15 minutes, without asking CAMS again.
2. The job runs in `cams.yml` or from cron on the owner's server. It checks the Gmail sign-in, marks the row `waiting`, submits the CAMS form once and polls Gmail for up to 10 minutes, doubling the wait between checks from 1 to at most 30 minutes (on a server the wait carries over to the next cron run). Every run first looks for emails already awaited (`waiting` rows), so running it again never repeats a request. For a manual sync it accepts emails from the start of the statement's last day (IST), so the CAMS form may be filled in before the sync is started. An email that does not match (PAN, period, password) is skipped and the reason is saved in `message`. It never resubmits a request and stops at any CAPTCHA or block. If CAMS does not confirm the request, the sync fails at once with the text CAMS showed (in `message`, and in the log on a server only, because GitHub's logs are public).
3. An email counts only if it arrived after the request and its CAMS email, printed PAN (when the connection has a PAN) and period match. The parsed rows are saved in `preview` (status `ready`), and only then is the email labelled.
4. The app re-reads the row every 20 seconds while a sync is running and the page is visible (`core/data/cams.service.ts`), then shows the preview. `import_cams_sync` writes the reviewed preview in one transaction and clears it. It takes no rows from the browser. It refuses the import if a matched holding was deleted or a transaction belongs to another portfolio.

Each request has a `request_id`, so a job still working on an older request cannot overwrite a newer one. A Linux server can run the same command from cron ([setup](../scripts/tools/cams/README.md#syncs-queued-by-the-app)). The app offers only portfolios with a CAMS connection and hides the sync when there are none.

**Where a sync runs:** the owner chooses GitHub Actions or their own server with every request, and the choice is stored in `cams_syncs.runner` (`github` or `server`). For `github` the Worker starts `cams.yml`; for `server` it only queues the row, and the server's cron job picks it up. Each job reads only its own runner's rows (`GITHUB_ACTIONS` in the environment tells it which it is), so both can be active together. An awaited email is checked where its statement was requested. The dialog starts with the runner of the portfolio's last sync, or GitHub. A `server` sync still queued after 15 minutes shows as not started.

**Connections:** Settings › Connections saves one Zerodha connection (`kite_accounts`) and one CAMS connection (`cams_investors`) per portfolio, with their secrets in Supabase Vault ([security](SECURITY.md#secrets)), and one INDmoney Client ID (`indmoney_accounts`), which is not a secret. Deleting a portfolio deletes all three. The Worker reads the portfolio's API key or Client ID with the caller's token. The CAMS job and the server command read everything through `cams_job_settings` with the service role key.

**Price sources** (`scripts/jobs/providers.py`, one `PriceProvider` interface):
- India stocks: NSE's official daily bhavcopy (one CSV of all closing prices; the job looks back over weekends and holidays), and Yahoo Finance (`SYMBOL.NS`) for any symbol the bhavcopy lacks or has only for an earlier day. So a run during market hours (Settings › Run now) stores Yahoo's live price, dated today (`prev_close` keeps the last close, so day change works), and the evening run replaces it with the official close. On a tie (weekend, holiday, before the open) the bhavcopy wins.
- US stocks and US-listed employee equity: Yahoo Finance's public quote page. The job selects the newest timestamped regular, pre-market, after-hours or Blue Ocean ATS overnight trade for the requested ticker. When the quote page has no usable trade, the job tries Yahoo's unofficial daily chart endpoint. Prices use the New York calendar date. The database keeps the latest quote and the previous date's last stored quote, which can include extended-hours trades.
- USD/INR: Frankfurter (European Central Bank reference rate), Yahoo `INR=X` as the fallback.
- Schedule FA: Yahoo's daily chart for past closes, turned back into as-traded prices with its split list; SBI's telegraphic transfer buying rate from the community archive [sbi-fx-ratekeeper](https://github.com/sahilgupta/sbi-fx-ratekeeper), and Frankfurter for years before it begins.
- The jobs send an honest User-Agent (`portfolio-tracker-jobs/1.0`) and never pose as a browser or get around a site's bot checks.

**Formula parity:** `scripts/lib/calc.py` repeats the app's valuation formulas for the snapshot. `web/src/app/core/calc/fixtures/snapshot-case.json` holds inputs and expected totals that both `scripts/tests/test_calc.py` and `core/calc/snapshot-parity.spec.ts` check, so a formula changed on one side only fails CI.

## Environments
- `local`: Supabase CLI local stack (`npx supabase start` at the repo root; Docker required). It applies `supabase/migrations/` and mirrors the production auth/API settings from `supabase/config.toml`. Database tests and type generation run against it by default. Never test against production data with destructive scripts.
- `production`: the live Supabase project and the Cloudflare Worker (static assets plus `/api`).

## Decisions log
- Static SPA (no SSR) to stay free and simple.
- No custom data API: RLS is the authorization layer. The Worker only does what a browser cannot: hold the GitHub token and call Kite and INDmoney. It reaches the database with the caller's own token, never the service role key.
- Python for jobs: parsing and data scripts are simpler there; frontend stays pure TypeScript.
- Optimus UI provides the component library ([migration and conventions](OPTIMUS_MIGRATION.md)). The shell and page layouts adapt the MIT-licensed [Sparked template](https://github.com/openng-org/sparked/tree/3bf4cce4c200a551c8e874f98f905e0fc261c5d5). The upstream notice is in [web/SPARKED-LICENSE.md](../web/SPARKED-LICENSE.md).
- App lock stays in the browser (Dec 2026, owner's choice). Checking the PIN in Supabase would give one PIN for all devices and a server-enforced try limit, but the session would still be readable in the browser, so the lock could still be bypassed. Encrypting the stored session would close that gap, at the cost of pausing token refresh while locked and relying on newer WebAuthn features. Revisit if other people can use the owner's unlocked computer.
- Hosting on Cloudflare Workers static assets rather than Pages (Cloudflare's recommended path for new projects).
- First-load size: the Optimus UI theme lists only the components in use (`core/theme/preset.ts`; a new Optimus UI component needs its tokens added there), and the login page is not lazy, so a signed-out first visit paints after one script download.
