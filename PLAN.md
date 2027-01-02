# PLAN.md: Implementation plan

Goal: replace the Google Sheet "Portfolio" with a secure, free, responsive website (desktop and mobile) backed by Supabase, with daily automatic NAV and price updates.

Legend: `[ ]` todo, `[x]` done. **Human** = a task only the owner can do. Stop at the end of every phase for review.

## Status (update this when work lands)
_Last updated 2 Jan 2027._ Phases 0–24 are built and live, apart from the open items below. Phases 25 to 28 are built but not live. Migrations through `0058` are applied in production (`0059` to `0067` are not), and the Google Sheet is retired. Keep this section to the current state: git history holds the change log.

### Open
**Owner:**
- [ ] [Schedule FA](docs/DATA_ENTRY.md#schedule-fa-for-the-income-tax-return): compare the rows with the broker statement, and check the file with a tax adviser before filing.
- [ ] Move the Kite and CAMS settings into the app: migrations `0057` and `0058` are applied; update the server's checkout, push, then enter each portfolio's connections (Phase 25). This covers the second Kite account and the second CAMS email.
- [ ] Start using Expenses: apply `0059` and `0060`, then push, then choose categories and set budgets (Phase 26).
- [ ] Set up Sync from INDmoney: apply `0061` to `0064` before pushing, save your Client ID, then check it with your own account before any trade import is built (Phase 27).
- [ ] Add Indian stock trades: apply `0065` to `0067` before pushing, then import each portfolio's full history and work through the share warnings (Phase 28).

**Optional:** Cloudflare Access in front of the site (Phase 9); financial-year filtering for employee equity (Phase 19).

### What is built
| Area | State | Details |
|---|---|---|
| Overview | Net worth, 1 Day Change, daily contributors, history with invested lines, allocation, comparison by portfolio | [UI](docs/UI_SPEC.md#overview), [calculations](docs/DATA_MODEL.md#overview-calculations) |
| Mutual funds | Holdings, category allocation, transactions, XIRR, long-term and short-term units with estimated tax | [UI](docs/UI_SPEC.md#mutual-funds) |
| CAMS | Statement file import, Sync from CAMS on GitHub or your server, and a Linux command for monthly runs | [Data entry](docs/DATA_ENTRY.md#mutual-fund-transactions-from-cams-cas) |
| SIP & Redemptions | Monthly and yearly activity with realized P&L | [UI](docs/UI_SPEC.md#sip--redemptions) |
| Indian stocks | CSV import and Sync from Kite; trades beside the holdings, with XIRR | [Data entry](docs/DATA_ENTRY.md#indian-stocks) |
| US stocks | Holdings derived from trades, wallet, dividends, extended-hours prices, comparison with INDmoney, holdings import for portfolios without trades, and a saved sync beside the trades for the others | [Data entry](docs/DATA_ENTRY.md#us-stock-wallet-and-trades) |
| Dividends, PF, PPF | Yearly totals and passbooks; dividend import from Zerodha and INDmoney | [Report guide](docs/REPORTS.md) |
| NPS, fixed deposits, savings | Units with daily NAVs, maturity values, balance history | [UI](docs/UI_SPEC.md#nps) |
| RSU/ESOP and ESPP | Grants, vesting, exercises, payroll wallets, purchases, sales | [Data entry](docs/DATA_ENTRY.md#employee-equity) |
| Schedule FA | Table A3 rows and CSV for a calendar year | [UI](docs/UI_SPEC.md#schedule-fa) |
| Insurance | Policies, premiums due and payments; outside net worth | [UI](docs/UI_SPEC.md#insurance) |
| Expenses | Expenses and income typed by hand, monthly budgets, recurring items, yearly totals; outside net worth | [UI](docs/UI_SPEC.md#expenses) |
| Credit cards | Monthly bills and a yearly view | [UI](docs/UI_SPEC.md#cards-monthly-bill-management) |
| App lock | Optional PIN, Face ID or fingerprint per browser | [Limits](docs/SECURITY.md#app-lock) |
| Jobs | NAV, NPS NAV, XIRR, prices, snapshot, keep-alive; Run now from the app | [Runbook](docs/RUNBOOK.md#jobs) |
| Backups | Weekly, encrypted, in a private repo; restore tested 27 Dec 2026 | [Runbook](docs/RUNBOOK.md#backups) |
| Security | Audit of 28 Dec 2026 found no vulnerabilities; its hardening notes are applied | [Security](docs/SECURITY.md) |

### History worth knowing
- The GitHub repo was recreated on 5 Nov 2026 because the original stopped accepting pushes. Secrets, Renovate and Cloudflare were reconnected. It is now public.
- Hosting moved from Cloudflare Pages to Workers static assets.
- GitHub's scheduled runs started 3–7 hours late, so Cloudflare Cron Triggers start the NAV and price workflows (Phase 15).
- Sign-in emails use custom SMTP (Gmail App Password) so the template can carry the code. The project sends 8-digit codes.
- Optimus UI replaced PrimeNG ([migration guide](docs/OPTIMUS_MIGRATION.md)).
- CAMS did not confirm the last five requests made from GitHub (25 and 27 Dec 2026), so Sync from CAMS starts at **I'll request it myself**.
- INDmoney's "after Tax" columns hold the tax itself. Both dividend imports take it off the dividend.
- Kite reports the exchange a holding was bought on, so a BSE holding can still be an NSE-listed symbol.

## Scope
**v1 (Phases 0–10):** Overview, Mutual Funds (per portfolio), Stocks (India, US), RSU, Savings, Credit Cards, Settings, auth, daily NAV/price jobs, daily snapshots (history chart), monthly credit card bills, backups, PWA. Phases 11–24 added the rest.
**Backlog (do not build now):** Loans, SIP scheduling.

## Assumptions (confirm with the owner if any is wrong)
- One login (the owner). No public sign-up. Several **portfolios** (for example Me and Wife) live under that one login; there are no per-portfolio logins.
- Amounts are INR unless the row is a US stock or employee equity held in USD (converted using a stored USD/INR rate).
- `MF`, `MF2`, `MF3` (and `Stocks`, `Stocks2`, `Stocks3`) are different people's portfolios, not duplicates. They become rows in the `portfolios` table. Default totals are the **family total (All portfolios)**, with a switcher for one portfolio. Confirm names and the Stocks mapping with the owner in Phase 3.
- Mutual-fund transactions come only from the owner's CAMS detailed CAS. Which other areas keep a ledger is listed in `AGENTS.md` (hard rule 5). Market data is latest-only except for Schedule FA (see `docs/DATA_MODEL.md`).
- Credit cards are managed monthly: one bill per card per month that can be marked paid.
- Free tiers only: Supabase Free, Cloudflare Workers Free, GitHub Actions Free.

---

## Phase 0: Prerequisites (Human)
- [x] **Human:** Create a GitHub repo (private at first, public now) and push this folder as the first commit.
- [x] **Human:** Create a Supabase project (free). Note project URL, anon key, service role key.
- [x] **Human:** In Supabase Auth settings: disable "Allow new users to sign up". Enable email magic link (and optionally Google). Create the owner user manually (Auth > Users > Add user). Copy the user UUID.
- [x] **Human:** Create a Cloudflare account and a Worker connected to the GitHub repo (Pages at first; switched to Workers static assets, Cloudflare's recommended path, in Phase 9) (settings are filled in Phase 9).
- [x] Add `.gitignore` (node_modules, dist, `.env*` except `.env.example`, `scripts/data/`, `__pycache__`, `.angular`).

**Acceptance:** repo exists, Supabase project exists with sign-up disabled, owner user exists.

## Phase 1: Scaffold the frontend
- [x] Create the Angular app in `web/` (standalone, routing, SCSS, strict TS, no SSR).
- [x] Install Optimus UI with the Aura theme and `@openng/optimus-ui-themes`; configure light and dark mode via a CSS class on `<html>` (`.app-dark`), initial value from `prefers-color-scheme`.
- [x] Install Tailwind CSS (layout utilities only) and make sure it does not conflict with Optimus UI styles (use CSS layers).
- [x] Install `@supabase/supabase-js`, Chart.js, and testing tools (unit + Playwright).
- [x] Environment handling: read `NG_APP_SUPABASE_URL` and `NG_APP_SUPABASE_ANON_KEY` at build time (document the chosen approach in AGENTS.md commands).
- [x] Set up ESLint, Prettier, and a GitHub Actions CI workflow (`.github/workflows/ci.yml`: install, lint, test, build) on every pull request.
- [x] Create folder structure from AGENTS.md (`core/`, `features/`, `shared/`).

**Acceptance:** `npm start` shows a blank themed shell; `npm run build` and CI pass.

## Phase 2: Database and security
- [x] Review `supabase/migrations/0001_init.sql`; adjust to `docs/DATA_MODEL.md` if they differ and keep both in sync.
- [x] **Human:** Apply the migration (Supabase SQL editor or `supabase db push` with the CLI).
- [x] Generate TypeScript types into `web/src/app/core/db.types.ts` and add an npm script `gen:types`.
- [x] Test the market-data upsert functions (`scripts/tests/test_upserts.py`): a newer date moves the old value into `prev_*`; the same date corrects the value without moving it; an older date is ignored; the anon and authenticated roles cannot execute the functions; a row with `is_manual = true` is not overwritten by `upsert_stock_price` or `upsert_fx_rate`.
- [x] Write an RLS test script (`scripts/tests/test_rls.py`): with the anon key and no login every table returns nothing or is rejected; with a second throwaway user (created in the test, deleted after) owner tables return zero rows of the owner's data.
- [x] Confirm views use `security_invoker = true` (verified by `test_rls.py`: a second user sees no rows through any view).

**Acceptance:** all tables have RLS enabled; RLS tests pass; an unauthenticated REST call returns no data.

## Phase 3: Data loading (done by the owner, no import tooling)
The owner loads their own data into Supabase. **Do not write an import script or read the Google Sheet.**
- [x] Write `docs/DATA_ENTRY.md` (already provided as a starting point; keep it accurate): table order, required columns, CSV headers for Supabase's table-editor CSV import, and SQL snippets for tables that reference other tables.
- [x] First-run experience in the app: when `portfolios` is empty show a welcome screen ("Create your first portfolio"); when a page has no holdings show an empty state with an Add button, so the app is fully usable even if the owner types everything in through the UI. (Welcome screen and the shared `EmptyState` with an action are done; each Phase 6 page uses `EmptyState` for its no-holdings case.)
- [x] Add a "Data check" section in Settings listing problems the owner can fix: funds with no `scheme_code`, funds whose `scheme_code` was not found in the latest AMFI file (the NAV job writes these into `job_runs.message`), stocks without a price, cards with no bill day or due day.
- [x] **Human:** load the data (CSV import, SQL, or the app's forms) and compare totals with the Google Sheet. Mapping hints are in `docs/SHEET_MAPPING.md`. Confirmed 28 Dec 2026.

**Acceptance:** the app works from an empty database; the Data check lists any holdings the jobs cannot price.

## Phase 4: Auth and app shell (responsive)
- [x] Supabase auth service (signal-based session), login page (email magic link; Google button if enabled), route guard for all pages, logout.
- [x] App shell: desktop >= 1024px = left sidebar; mobile = bottom tab bar (Overview, MF, Stocks, More) and a "More" sheet (RSU, Savings, Cards, Settings). Top bar with page title, refresh button, theme toggle, "last updated" time.
- [x] Global components: `MoneyPipe` (INR en-IN / USD), `PlColorDirective` (green positive, red negative, neutral zero), `StatCard`, `EmptyState`, `ErrorState`, skeleton loaders.
- [x] Portfolio switcher in the top bar (All, then one entry per active portfolio), persisted in `settings`; every page's data and totals respect it. Default is All.
- [x] Session persistence and auto-refresh of tokens; sign out when token is invalid.

**Acceptance:** unauthenticated users only see login; layout switches correctly at 767/768 and 1023/1024 px; no horizontal scroll at 360px.

## Phase 5: Core calculations (pure functions + tests)
- [x] `core/calc/mf.ts`, `stocks.ts`, `rsu.ts`, `savings.ts`, `cards.ts` implementing formulas in `docs/DATA_MODEL.md` ("Calculations" and "Credit card bills"), including portfolio-scoped totals (one portfolio or all active).
- [x] Unit tests with fixtures including: missing NAV, stale NAV date, zero units, negative P&L, USD conversion, RSU with partial vesting, card due-date computation (due day before and after bill day, short months), bill status (awaiting, unpaid, partial, paid, overdue), and totals across several portfolios.

**Acceptance:** all calculation tests pass; coverage of `core/calc` at least 90%.

## Phase 6: Feature pages
Build each page per `docs/UI_SPEC.md`. For every page: loading, empty and error states; desktop table + mobile card list; Playwright screenshots at 390x844 and 1440x900.
- [x] **Overview:** stat cards (MF value, MF today, Stocks value, Stocks today, RSU vested value, Savings, Card dues, Combined) for the selected portfolio or All, allocation donut chart, summary table with one row per portfolio plus a family total row, history line chart from `portfolio_snapshots`.
- [x] **Mutual Funds:** uses the portfolio switcher (All or one portfolio; in All mode show a portfolio column/tag), totals (current, invested, P&L and %, today), search, sort, column totals footer, NAV date shown with a stale-NAV badge, add/edit/delete holding dialog (portfolio, scheme code, units, invested, folio; the scheme code field explains where to find the AMFI code, and a fund-name search is optional: only add it if a free source such as mfapi.in is allowed in the CSP, and ask the owner first), CSV export.
- [x] **Stocks:** India and US tabs, same totals, quantity/avg price edit, USD to INR display toggle.
- [x] **RSU:** grants table, cards for total value (after tax INR), USD pre/after tax, vested value INR, current price, units (total, vested, sellable, pending, sold for tax). Edit grants.
- [x] **Savings:** total and account balances, per-account last-saved times, and one account dialog for editing or deleting.
- [x] **Cards (monthly management):** month selector (default current month), bills for that month with status chips (awaiting, unpaid, partial, paid, overdue), a section for unpaid bills from earlier months, "Create this month's bills" (rows with no amount for every active card), enter or edit a bill amount, **Mark paid** (full) and record a partial payment, notes, manage cards (add, edit bill/due day, deactivate). Summary cards: total pending, bills awaiting a statement, next due (red if within 3 days or overdue). Rules in `docs/DATA_MODEL.md`.
- [x] **Settings:** ~~manage portfolios (add, rename, reorder, deactivate; delete only with a strong confirmation)~~ (done in Phase 3), theme, manual price override (stock or FX), last job runs, data export (JSON), sign out.

**Acceptance:** each page matches `UI_SPEC.md`; totals equal the Google Sheet's within rounding for the same date's NAVs; all pages pass the responsive checks.
- [x] **Human:** compare the app's totals with the Google Sheet for the same date's NAVs (needs your data loaded and, for live NAVs, the Phase 7 jobs). Confirmed 28 Dec 2026.

Notes: the allocation is a segmented bar instead of a donut, and the Overview uses 3 stat columns on desktop (see `UI_SPEC.md`). The optional fund-name search (mfapi.in) was not added; the scheme code field explains where to find the code.

## Phase 7: Scheduled jobs
Put code in `scripts/jobs/`, workflows in `.github/workflows/`. All jobs use the service role key from GitHub Secrets and are idempotent.
- [x] `fetch_nav.py` + `nav.yml`: download AMFI `NAVAll.txt` (now https://portal.amfiindia.com/spages/NAVAll.txt), parse (`;` separated: scheme code; ISIN payout; ISIN reinvest; scheme name; NAV; date), for only the scheme codes present in `mf_holdings`, call the SQL function `upsert_mf_nav(code, nav, date)` via Supabase RPC (service role). Never store NAV history; the function keeps the latest and previous value only. Schedule (since 7 Nov 2026, cron in IST via `timezone: Asia/Kolkata`): daily at 23:37 IST and a retry at 08:17 IST, before the 08:37 snapshot. Handle holidays (no new date = no new rows, not an error).
- [x] `fetch_prices.py` + `prices.yml`: stock prices behind a `PriceProvider` interface. Default provider: choose the most reliable free source at implementation time (for example NSE/BSE bhavcopy for India, and a free quote source for US); document the choice and add a fallback. Write results with `upsert_stock_price(...)` and fetch USD/INR with `upsert_fx_rate(...)`; skip symbols whose row has `is_manual = true`. Schedule: weekdays after Indian market close and after US close.
- [x] `snapshot.py`: compute and upsert one row per portfolio per day into `portfolio_snapshots` (uses the same formulas as the frontend; share logic via SQL view or duplicate with tests that compare).
- [x] `backup.py` + `backup.yml`: weekly export of all owner tables to JSON, encrypt with `age` using `BACKUP_AGE_RECIPIENT`, commit to a separate PRIVATE backup repo (or upload as a workflow artifact with 90-day retention if the owner prefers).
- [x] Keep-alive: the daily NAV job already counts as activity, but also run a trivial query weekly so the free project is never paused.
- [x] Failure notification: workflow failure emails the owner (GitHub default) and also write a `job_runs` row (name, status, message, time). Show last-run status in Settings.

**Acceptance:** manual `workflow_dispatch` of each job succeeds; re-running creates no duplicates; NAV date shown in the MF page advances.
- [x] **Human:** add the GitHub secrets `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `BACKUP_AGE_RECIPIENT` (make the key with `age-keygen`, keep the private half offline; see `docs/RUNBOOK.md`), push, then run each workflow once from the Actions tab and check Settings › Job runs.

Notes: sources are NSE bhavcopy (India), Yahoo Finance (US, and India fallback; Stooq now blocks scripts), Frankfurter (USD/INR), AMFI (NAVs); see `docs/ARCHITECTURE.md`. Backups went to a workflow artifact at first; since 27 Dec 2026 they go to a private repo. Only held codes and symbols are fetched and stored.

## Phase 8: PWA, accessibility, performance
- [x] PWA: manifest, icons, service worker (cache app shell only, never cache API responses containing financial data), installable on iOS and Android. Sign-in also accepts the code from the email, because the iPhone home-screen app cannot use a link that opens in Safari.
- [x] **Human:** paste `supabase/templates/magic_link.html` into Supabase › Authentication › Emails › Magic link (see docs/RUNBOOK.md), then install the app on your phone and sign in with the code. Editing templates needed custom SMTP (Gmail App Password); the project sends 8-digit codes.
- [x] Accessibility: keyboard navigation, focus states, labels on icon buttons, contrast AA in both themes, color is never the only signal for gain/loss (also show +/- sign). `e2e/accessibility.spec.ts` runs axe-core (WCAG 2.1 A/AA) on every page and an edit dialog, light and dark, phone and desktop, and checks dialogs open and close from the keyboard with focus returned.
- [x] Performance: lazy-load feature routes, initial JS under ~300 KB gzip, Lighthouse mobile performance >= 90. Done: feature routes lazy, initial JS 176 KB gzip (from 199), Lighthouse mobile 89–91 on the local production build (accessibility 100, best practices 100).
- [x] **Human:** run https://pagespeed.web.dev on the live `/login` URL (mobile) to confirm >= 90 on Cloudflare's edge. Result 5 Nov 2026: performance 99–100 (FCP/LCP 0.8 s), accessibility 100, best practices 100. SEO 54 is intentional: the site is `noindex` (meta tag, `X-Robots-Tag`, `robots.txt`) so search engines never list it.
- [x] Privacy mode: a "hide amounts" toggle (masks all money values with ••••) persisted locally, useful in public.

## Phase 9: Deploy
- [x] Workers static assets config (`web/wrangler.jsonc`: output folder, single-page-application fallback). Cloudflare now recommends Workers over Pages for new projects.
- [x] **Human:** create the Worker from the GitHub repo: root `web`, build `npm ci && npm run build`, deploy `npx wrangler deploy`, `NG_APP_*` as build variables (Node version comes from `web/.node-version`).
- [x] SPA fallback and security headers per `docs/SECURITY.md`. `npm run build` writes `_headers` (CSP with the Supabase origin from `NG_APP_SUPABASE_URL`, HSTS, nosniff, Referrer-Policy, frame-ancestors none). No `_redirects`: unknown paths get `index.html` through `not_found_handling: single-page-application`. Critical-CSS inlining is off because its inline script would be blocked by the CSP.
- [x] **Human:** add GitHub secrets: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_AGE_RECIPIENT` (all set 5 Nov 2026; a backup was downloaded and decrypted). `OWNER_USER_ID` turned out not to be needed. The repo was recreated on 5 Nov 2026 after GitHub stopped accepting ref updates on the original; the secrets were re-added there.
- [ ] Optionally restrict access further with Cloudflare Access (free for up to 50 users) in front of the site.
- [x] Supabase Auth: set Site URL and redirect URLs to the deployed domain.

**Acceptance:** production site loads over HTTPS, login works from phone and desktop, jobs run on schedule.

## Phase 10: QA and cutover
- [x] Full Playwright suite on Chromium plus WebKit mobile emulation (`iphone` project: WebKit as an iPhone 15; 76 tests pass across mobile, desktop and iPhone).
- [x] **Human:** manual test on a real phone (install to the home screen, sign in with the code, add and edit a holding, toggle hide amounts and dark mode). Confirmed 28 Dec 2026.
- [x] Reconcile: compare Overview totals with the Google Sheet for the same day. MF, Stocks and Savings match (6 Nov 2026); RSU and Card dues match (28 Dec 2026).
- [x] Security checklist in `docs/SECURITY.md` fully ticked.
- [x] Write `docs/RUNBOOK.md`: how to restore from backup, rotate keys, add a new fund, fix a failed job. Restore is `scripts/tools/restore.py` (plan, typed confirmation, rollback on failure, `--replace`, `--owner-email` for a new project), tested in `scripts/tests/test_restore.py`.
- [x] **Human:** rehearse a restore once: a real backup into the local database (docs/RUNBOOK.md › Rehearse a restore). Done 27 Dec 2026.
- [x] **Human:** run both systems in parallel for 1 to 2 weeks, then retire the sheet (keep it read-only as an archive). Confirmed 28 Dec 2026.

**Acceptance:** totals reconcile; owner signs off.

## Phase 11: Run jobs from the website
- [x] Migration `0002_job_triggers.sql`: `job_triggers` (one row per job) with `claim_job_trigger` (atomic 30-minute lock) and `release_job_trigger`; RLS read-only for `authenticated`, nothing for anon. Tested in `scripts/tests/test_job_triggers.py` and `test_rls.py`.
- [x] Cloudflare Worker `web/worker/` for `POST /api/jobs/:job` (`fetch_nav` → `nav.yml`, `fetch_prices` → `prices.yml`): checks the sign-in and takes the lock through Supabase with the caller's token, dispatches the GitHub workflow, releases the lock if GitHub refuses. Only `/api/*` runs the Worker. Tests: `npm run test:worker`.
- [x] Settings › Job runs: Run now on NAVs and prices, "Available again at …", result or reason under the row, Job runs re-checked after two minutes. Playwright at all three viewports with `/api` stubbed.
- [x] **Human:** create the fine-grained GitHub token and the four Worker variables (docs/RUNBOOK.md › Set up Run now).
- [x] Security Advisor follow-up (`0003_tighten_shared_tables.sql`): `rls_auto_enable()` no longer callable by anon or authenticated; `job_runs` and `mf_nav_latest` read-only for signed-in users.
- [x] **Human:** apply `0002_job_triggers.sql` and `0003_tighten_shared_tables.sql` to production before pushing, then push and press Run now once.

**Acceptance:** Run now starts the workflow and shows its result in Job runs; a second press within 30 minutes is refused with the time it frees up; no GitHub or service key in the bundle.

## Phase 12: Provident fund (PF)
The owner asked for PF tracked like the sheet's PF tab: one row per company, wage month and contribution type (monthly or interest) with employee, employer and pension amounts. This is the app's one ledger (AGENTS.md rule 5 exception).
- [x] Migration `0004_pf.sql`: `pf_entries` (owner RLS; interest only in March with pension 0; unique per company, month and type) and `portfolio_snapshots.pf_balance`. Tested in `test_pf.py`, `test_rls.py`, backup/restore round trip; a test keeps the backup and app-export table lists identical.
- [x] Calculations `core/calc/pf.ts` (balance = employee + employer + interest, pension apart, financial years, next-month draft) with Python parity in `lib/calc.py` and the shared fixture; the snapshot job writes `pf_balance`.
- [x] PF page: stat cards, by company with Add next month, passbook table/cards filtered by company and financial year, add/edit/delete dialog (monthly or interest). Nav item PF; More sheet in three columns. E2E at all three viewports; axe in both themes including the dialog.
- [x] Overview gained a PF balance, PF allocation and a PF history series.
- [x] **Human:** apply `0004_pf.sql` to production (SQL editor), then push.
- [x] `0005_pf_month_uniqueness.sql`: wage month may be any day; one monthly row and one interest row per portfolio, company and calendar month.
- [x] **Human:** apply `0005_pf_month_uniqueness.sql` to production (SQL editor), then push.
- [x] `0006_pf_wage_month_and_transaction_date.sql`: wage month as Jan…Dec plus wage year, a transaction date on every row, interest without a wage month and unique per financial year of its date. **Deletes existing PF rows** (the owner reloads them in the new CSV format).
- [x] **Human:** apply `0006` to production (after `0005`), push, then reload PF data (docs/DATA_ENTRY.md, new CSV headers). Done 7 Nov 2026.
- [x] **Human:** load past PF months (Add next month in the app, or CSV/SQL per docs/DATA_ENTRY.md). Loaded 7 Nov 2026.
- [x] Every date field uses the Optimus UI DatePicker (`shared/ui/date-input.ts`, "7 Nov 2026", stored as `YYYY-MM-DD`); E2E picks dates with `pickDate()`; axe audits the open calendar.
- [x] Add wage follows the EPS wage ceiling of ₹25,000 from 17 September 2026 (`core/calc/pf.ts`, docs/DATA_MODEL.md).

**Acceptance:** the PF balance and pension match the passbook; adding a month is one tap on Add next month and Save; the next morning's snapshot shows a PF point in the history chart.

## Phase 13: Public Provident Fund (PPF)
The owner asked for PPF as dated rows (investment or interest) with investment and interest shown per financial year. Each row also has an account name, so one portfolio can hold several PPF accounts. A ledger by the owner's choice (AGENTS.md rule 5 exception).
- [x] Migration `0007_ppf.sql`: `ppf_entries` (owner RLS; amount > 0; one interest row per account and financial year) and `portfolio_snapshots.ppf_balance`. Tested in `test_ppf.py`, `test_rls.py`, `test_jobs.py` (snapshot) and the backup/restore round trip; backup and app export include it.
- [x] Calculations `core/calc/ppf.ts` (balance, per account, per financial year with closing balance, room left, over-limit and below-minimum flags; `fyStart`/`fyLabel` moved to `common.ts`) with Python parity in `lib/calc.py` and the shared fixture; the snapshot job writes `ppf_balance`.
- [x] The [PPF page](docs/REPORTS.md#ppf) shows balance, invested amount, interest and this year's deposits. The account filter applies to Yearly balances and Passbook. Select a year to review, edit or delete entries. E2E covers all three viewports and axe checks both themes including the dialog. The local seed adds a sample PPF passbook.
- [x] Overview gained a PPF balance, PPF allocation and a PPF history series.
- [x] **Human:** apply `0007_ppf.sql` to production (SQL editor), then push. Done 7 Nov 2026.
- [x] **Human:** load PPF data (Add investment / Add interest in the app, or CSV/SQL per docs/DATA_ENTRY.md). Loaded 7 Nov 2026 (CSV import).

**Acceptance:** per-year investment and interest match the PPF passbook; the balance matches the latest passbook balance; the next morning's snapshot shows a PPF point in the history chart.

## Phase 14: National Pension System (NPS)
The owner asked for NPS as two tables: the account's current state (units per scheme) and its contributions (date, self or employer, amount), with a table per financial year and an XIRR. Schemes are rows, not columns: each has its own NPS code and NAV. Tier I only for now (a tier column would be a new migration). Contributions are a ledger by the owner's choice (AGENTS.md rule 5 exception); NAVs stay latest-only.
- [x] Migration `0008_nps.sql`: `nps_holdings` (one row per portfolio, account and scheme class E/C/G/A; units, scheme code, units as of), `nps_contributions` (self or employer, amount > 0), both with owner RLS; latest-only `nps_nav_latest` with `is_manual` and `upsert_nps_nav` (service role only); `portfolio_snapshots.nps_value`. Tested in `test_nps.py`, `test_rls.py`, `test_upserts.py`, `test_jobs.py` (snapshot) and the backup/restore round trip; backup and app export include both tables.
- [x] Job `fetch_nps_nav`: NPS Trust's latest-NAV export, falling back to Protean CRA's dated daily file; only held codes; a second, independent job in `nav.yml`, so the schedule and Run now cover it. Parsers tested on samples of both real formats.
- [x] Calculations `core/calc/xirr.ts` (Actual/365, Newton with a bisection fallback; checked against Excel's XIRR example) and `core/calc/nps.ts` (value, invested split, P&L, day change, XIRR per account and overall, scheme mix, per financial year, units-behind flag), with Python parity for `nps_value` through the shared fixture.
- [x] NPS page: stat cards (value, invested, P&L, XIRR, this year's contributions), By account (scheme mix bar, Update units, Add scheme, Add contribution), Schemes table/cards, By financial year filtered by account, Contributions filtered by contributor and year, with add/edit/delete dialogs. Data check flags NPS schemes without a usable code. Nav item NPS. E2E at all three viewports; axe in both themes including the dialogs. Local seed adds a sample NPS account.
- [x] Overview: NPS card with today's change (stat grid keeps full rows with eight cards), NPS in the allocation bar (seventh series colour, magenta), history switch adds NPS.
- [x] Fixes found on the way: allocation-bar labels now meet 4.5:1 on every series colour; the link in the Overview "no price yet" note is underlined.
- [x] **Human:** apply `0008_nps.sql` to production (SQL editor), then push. Done 8 Nov 2026.
- [x] **Human:** load NPS data: each scheme with its units and scheme code (Add scheme, or CSV/SQL per docs/DATA_ENTRY.md), then contributions. After each statement, Update units. Loaded 8 Nov 2026.

**Acceptance (met 8 Nov 2026, checked by the owner):** units × NAV matches the latest NPS statement value (within a day's NAV move); per-year self and employer totals match the transaction statement; the XIRR is in line with the statement's or a spreadsheet XIRR on the same flows; the next morning's snapshot shows an NPS point in the history chart.

## Phase 15: Jobs on time
GitHub's `schedule` runs started 3 to 7 hours late on every workflow (5–7 Nov 2026), and some were dropped; the snapshot could run before the morning NAVs.
- [x] Cloudflare Cron Triggers (UTC, `wrangler.jsonc` `triggers.crons`; 4 of the 5 free) dispatch `nav.yml` at 23:37 and 08:17 IST and `prices.yml` at 19:13 IST Mon–Fri and 04:23 IST Tue–Sat, through the Worker's GitHub token (`web/worker/schedule.ts`, shared dispatch with Run now; no Run now lock). Tests keep the code and `wrangler.jsonc` in step and check the IST times.
- [x] `snapshot.yml` runs when a NAV run completes, gated to 06:00–11:59 IST; the 08:37 IST schedule stays as a fallback. Backup and keepalive keep their GitHub schedules.
- [x] Docs: ARCHITECTURE (Jobs, on-time starts), RUNBOOK (jobs start late), AGENTS.md gotcha.
- [x] **Human:** after a day live, check that Cloudflare › Workers › portfolio-tracker › Settings lists the four Cron Triggers, that Workers Logs show `schedule: started …`, and that Actions shows NAV at about 08:17 IST (event `workflow_dispatch`) followed by Snapshot (event `workflow_run`). Confirmed 28 Dec 2026.

**Acceptance:** NAV, price and snapshot runs start within a few minutes of their times for a week; the day's snapshot is written after that morning's NAVs.

## Phase 16: Fixed deposits (FD)
The owner asked for an FD page: bank, date of investment, principal and rate, with each FD's maturity amount and days left as a progress bar. The owner chose a maturity date (not a tenure), per-FD compounding defaulting to quarterly (payout for interest paid out), and full Overview and history integration.
- [x] Migration `0009_fixed_deposits.sql`: `fixed_deposits` (owner RLS; principal and rate above 0, rate below 100, maturity after start, compounding check) and `portfolio_snapshots.fd_value`. Tested in `test_fd.py`, `test_rls.py`, `test_jobs.py` (snapshot) and the backup/restore round trip; backup and app export include it.
- [x] Calculations `core/calc/fd.ts` (maturity amount, value today, days left, progress, matured and maturing-soon flags, totals) with Python parity in `lib/calc.py` (`snapshot_values` now takes the day) and the shared fixture; the snapshot job writes `fd_value`.
- [x] FD page: stat cards (value today, principal, at maturity, next maturity), matured note, Active and Matured card grids with maturity amount, days left and a term progress bar, add/edit/delete dialog with a live maturity preview. Nav item Fixed deposits. E2E at all three viewports; axe in both themes including the edit dialog. Local seed adds sample FDs.
- [x] Overview: FD card (stat grid now three rows of four from 1024px), FD in the allocation bar (eighth series colour, brown), history switch includes FD.
- [x] The shared edit dialog's red Delete text button now meets 4.5:1 in light mode (first audited here).
- [x] **Human:** apply `0009_fixed_deposits.sql` to production (SQL editor), then push. Done 8 Nov 2026.
- [x] **Human:** add your FDs (Fixed deposits › Add FD, or CSV/SQL per docs/DATA_ENTRY.md). Added 8 Nov 2026.

**Acceptance:** each FD's maturity amount matches the bank's receipt within a few rupees; days left count down daily; the next morning's snapshot shows an FD point in the history chart.

## Phase 17: Dividends
The owner asked for a separate page to record dividends received (market, symbol, date, amount) and see them per financial year, with no change to the home page. The owner chose: US rows keep both the rupees credited and the dollars paid (the rate changes); a per-year table with a per-stock view of the chosen year; symbols typed freely with suggestions from stock holdings.
- [x] Migration `0010_dividends.sql`: `dividends` (owner RLS; market IN/US, upper-case symbol up to 20 characters, `amount_inr` above 0, `amount_usd` above 0 and required exactly for US). Tested in `test_dividends.py`, `test_rls.py` and the backup/restore round trip; backup and app export include it.
- [x] Calculations `core/calc/dividends.ts` (per financial year with India/US split, per stock for a year, this FY / last FY / all time) with unit tests. App only: no snapshot column, no Python parity needed.
- [x] Dividends page: stat cards, then tabs By year (a year opens By stock for it), By stock and Entries with a shared year filter (All years by default), add/edit/delete dialog (₹ hint at today's rate for US). Nav item Dividends (More sheet on phones). E2E at all three viewports; axe in both themes including the US dialog. Local seed adds sample dividends.
- [x] **Human:** apply `0010_dividends.sql` to production (SQL editor), then push. Done 16 Nov 2026.
- [x] **Human:** add your dividends (Dividends › Add dividend, or SQL/CSV per docs/DATA_ENTRY.md). Done 16 Nov 2026.

**Acceptance:** each financial year's total matches the dividends credited in the bank and broker statements for that year; US rows show the dollars paid next to the rupees credited; Overview is unchanged.

## Phase 18: Mutual Fund Transactions
- [x] Add `mf_transactions` with owner RLS, unique source key, folio/date indexes, and update it into app export, weekly backups, and restore.
- [x] Local `tools.import_cas` parses original CAMS detailed CAS PDFs with `casparser`; preview by default, assign every folio in a PDF to one active portfolio, and confirm explicitly before writing. Re-imports upsert transaction rows and overwrite units/cost on matching positions only; manual edits remain until a subsequent import. Add focused parser/mapping/write tests.
- [x] Add portfolio-level and folio-level MF XIRR from external cash flows and latest current value. Show folio XIRR beside P&L in the main fund table/card; click or keyboard-activate a fund row/card to open that fund's transactions and absolute P&L, while keeping the existing manual edit flow. Add calculation and E2E coverage.
- [x] Update data-entry/runbook/security docs and generated DB types; verify RLS, backups, restore, mobile/desktop layout, lint, tests and build.
- [x] **Human:** apply migrations `0011_mf_transactions.sql`, `0012_mf_transaction_portfolio.sql`, and `0013_mf_transaction_side.sql` to production, deploy the app and import a fresh CAMS statement.
- [x] **Human:** reconcile production Live XIRR and overall XIRR.
- [x] **Human:** confirm the corrected fund-level XIRR in production.

**Acceptance:** repeated imports do not duplicate transactions; imported closing units/cost replace manual values only for matching fund/folio rows; XIRR matches an independent Actual/365 XIRR calculation; transaction and holding data remain isolated by owner RLS.

## Phase 19: Employee Equity
- [x] Replace RSU grant balances with an owner-scoped ledger for RSU and ESOP grants, scheduled and actual vesting, exercises, multi-lot sales and cashless bank reconciliation.
- [x] Add company, grant and grant-type filters, lot-level FMV-based P&L, Indian holding-period classification, and market-qualified listed quotes with optional private marks.
- [x] Use shares held for Overview and daily history. Integrate Settings, JSON export, encrypted backup and restore.
- [x] Verify the local migrations and generated types, lint, build and bundle scan, 349 app tests, 17 Worker tests, 319 Python tests, and 99 browser checks across the full run and iPhone keyboard rerun (3 intentional skips).
- [x] Show field errors for tax withholding above the gross vested quantity or allotment before vesting. Verify correction and save on desktop Chrome, mobile Chrome and iPhone WebKit.
- [x] Match control heights in the equity dialogs and align desktop rows when labels wrap.
- [x] **Human:** apply migrations `0014`–`0017` and deploy the Employee Equity changes to production.
- [x] **Human:** confirm the grants and held shares are reflected in Overview and verify the first production price, snapshot and backup runs after the cutover. Confirmed 28 Dec 2026.
- [ ] Consider financial-year filtering in a later release.

## Phase 20: ESPP
- [x] Track overlapping offerings, editable purchase dates, pooled and per-offering balances, refunds, carry-forwards and statement reconciliation.
- [x] Record funded and historical purchases, delivery, independent funding and payroll FX, reported payroll gain and tax basis. Reuse the sale dialog.
- [x] Integrate portfolio scope, Overview, latest quotes, daily snapshots, export and encrypted backup and restore.
- [x] Include ESPP holdings and sales in the all-types Employee Equity summary.
- [x] Verify lint, the production build, 353 app tests, 17 Worker tests, 350 Python tests, and 102 browser checks across the full suite and targeted reruns (3 intentional skips).
- [x] **Human:** apply migrations `0018` and `0019` after Phase 19 and deploy the ESPP changes to production.
- [x] **Human:** reconcile one completed ESPP offering against payroll and the broker. Confirmed 28 Dec 2026.

---

## Phase 21: Visual refresh
- [x] Polish the shared theme, navigation, cards, tables, form layout and states in both themes.
- [x] Refine Overview balances, disclosures and chart.
- [x] Polish each feature page, sign-in and first-run setup using the shared visual language.

**Acceptance:** Chrome and iPhone WebKit checks pass at the supported widths. Both themes meet the existing WCAG 2.1 AA checks. Portfolio scope, privacy, and editing flows continue to work.

## Phase 22: Balances-first UI preview

- [x] Group navigation, surface portfolio scope on phones, and add a direct Cards tab (Cards later moved to More when the stock pages were split).
- [x] Preview the Networth Overview, streamlined Mutual Funds filters, and dues-first Credit Cards layout.
- [x] Verify lint, TypeScript, 443 unit tests, the production build, the bundle secret scan, and the full Playwright matrix (103 passed, 5 expected skips). Capture the preview with fictional data in both themes.
- [x] Verify the phone safe-area spacing and keyboard navigation in mobile Chrome and iPhone WebKit using simulated viewport changes. The full Playwright run and one targeted rerun covered 105 passing checks with 6 expected skips.
- [x] Verify the Savings account editor and last-saved timestamp on mobile Chrome, iPhone WebKit, and desktop Chrome.
- [x] **Human:** check the header and keyboard on a physical iPhone and review the desktop and mobile layouts in both themes.

## Phase 23: Sync Indian stocks from Zerodha Kite

- [x] Worker routes `/api/kite/accounts`, `/api/kite/login` and `/api/kite/holdings` with the session check, checksum exchange and immediate logout, plus unit tests.
- [x] Stocks › Sync from Kite: account and portfolio dialog, the `/stocks/kite-callback` route with a state check, and a handoff to the shared import preview with T1 quantity.
- [x] Unit tests for the mapping, the service and the callback. Playwright spec `e2e/stocks-kite.spec.ts` and accessibility audits for the dialog and the callback error.
- [ ] **Human:** for the second Kite account, set the app's redirect URL to `https://<site>/stocks/kite-callback`, add it under its portfolio in Settings › Connections, and compare its first sync with Kite's Holdings, including pledged and T1 shares. The first account is done.

**Acceptance:** an on-demand sync per Zerodha account previews additions, updates and missing holdings before writing, and no Kite token or secret reaches the browser bundle, logs or the database.

## Phase 24: Sync mutual funds from CAMS

- [x] 24A: migration `0042_cams_syncs.sql` (queue, preview, atomic import), `tools.cams.sync`, `cams.yml`, and tests for the job, functions and RLS.
- [x] **Human:** apply `0042`, add the `cams` environment secrets, run the dry run, then one real sync. CAMS accepted GitHub's runners.
- [x] 24B: Worker routes `/api/cams/*`, Mutual Funds › Sync from CAMS (investor, portfolio and start date), progress, and the import preview, with unit, E2E and accessibility tests.
- [x] 24C: each request chooses its runner (GitHub Actions or the owner's server; migration `0045_cams_runner.sql`), and both jobs can be active together.
- [x] 24D: the owner can request the statement by hand and the job only looks for its email (migration `0054_cams_manual_request.sql`).
- [ ] **Human:** update the server's checkout.
- [ ] **Human:** add CAMS for the second portfolio in Settings › Connections, then review and import the first preview. The first investor is done.

**Acceptance:** a sync per investor previews additions and updates before writing, submits each CAMS request once, and leaves no personal data in public logs or artifacts.

## Phase 25: Kite and CAMS settings in the app

- [x] Migration `0057_connections.sql`: accounts and investors under RLS, secrets in Supabase Vault, with tests.
- [x] Settings › Connections: add, edit and delete Zerodha accounts and CAMS investors, with unit, E2E and accessibility tests.
- [x] One connection of each kind per portfolio, without names and IDs (migration `0058_portfolio_connections.sql`). The Worker, the CAMS job and the server command look them up by portfolio, and the older settings are no longer read.
- [ ] **Human:** update the server's checkout, then push (`0057` and `0058` are applied). The syncs stop until the connections are entered: do that under each portfolio in Settings › Connections, then check one Kite sync and a CAMS dry run on GitHub and the server.
- [ ] **Human:** after that check, delete the unused settings: `KITE_ACCOUNTS` and `CAMS_INVESTORS` in Cloudflare; `CAMS_INVESTORS`, `CAMS_OWNER_ID` and `CAMS_CONFIRMATION_TEXT` in GitHub's `cams` environment and in the server's files.

**Acceptance:** Kite and CAMS work with no account settings in Cloudflare, GitHub or on the server, and no saved secret can be read back in the app.

## Phase 26: Expenses

- [x] Migration `0059_expenses.sql`: categories, budgets, recurring items and entries under RLS, in backups and the export, with tests.
- [x] Expenses page: Month (spending against budgets), Entries, Recurring (Add, Add all and Undo) and Year, with unit, E2E and accessibility tests.
- [ ] **Human:** apply `0059` and `0060` in production **before** pushing, then push, choose your categories and set budgets.

**Not included:** bank or CSV import, matching entries to card bills, foreign currency, receipts and reminders.

**Acceptance:** an expense takes one short form, a month shows what was spent, saved and left in each budget, and nothing here changes net worth.

## Phase 27: Compare US stocks with INDmoney

Reads INDmoney. It imports holdings into a portfolio without US trades, and keeps the latest sync beside the trades of one that has them. Importing trades, INDmoney quotes and a scheduled sync are later phases and are not built.

- [x] Worker routes `/api/indmoney/profile`, `/holdings` and `/wallet`: session check, GET only, token in the body, strict checks on every response, with unit tests.
- [x] US stocks › Sync from INDmoney: account check, share comparison, wallet balances beside the tracker's, refresh, and links to the CSV imports, with unit, E2E and accessibility tests. All of them use stubs.
- [x] Sign in with the MPIN and an authenticator code: only the Client ID is saved (Settings › Connections, migration `0061_indmoney_accounts.sql`), both codes are typed for each sync, and a pasted token still works. Tested against stubs.
- [x] Import holdings: a reviewed preview saves them for a portfolio without US trades (`0062_import_us_holdings.sql`) and sets its wallet balance to INDmoney's trading cash (`0063_us_cash_balance.sql`). Tested against stubs.
- [x] Two views for a portfolio with US trades: **INDmoney** (latest saved sync, counted in net worth and daily history) and **From trades** (CSV imports, used by Schedule FA), with a note where shares differ (`0064_us_syncs.sql`). Tested against stubs.
- [ ] **Human:** apply `0061` to `0064` in production **before** pushing: without `0061` Settings › Connections does not load, which also hides Sync from Kite and Sync from CAMS, and without `0064` holdings do not load. Then [set up the sign-in](docs/RUNBOOK.md#set-up-sync-from-indmoney-once-per-indmoney-account).
- [ ] **Human:** after a push, compare your own account. Check that every holding appears (with more than 10 holdings, this also checks paging), that fractional shares match INDmoney, and what trading and withdrawable cash include while a withdrawal or an order is pending.

**Acceptance:** a complete read shows every holding and wallet of the account, a failed or partial read never suggests a removal, and repeating it changes no holding, cash, P&L or snapshot. An import saves only ticked holdings, deletes only those marked Delete, and never runs beside US trades.

## Phase 28: Indian stock trades

Trades are kept beside the holdings and never change them, net worth or snapshots (the owner's choice).

- [x] Migration `0065_stock_trades.sql`: trades under RLS, in backups and the export, with tests.
- [x] Migration `0066_stock_trade_ids.sql`: the broker's instrument, trade and order IDs and external trade type on imported trades; imports match on the IDs and add them to trades saved without them.
- [x] Indian stocks › Trades: CSV import with a reviewed preview, add, edit, delete, filters, totals and export, with unit, E2E and accessibility tests.
- [x] XIRR per stock and for all stocks, with a warning where trades and holdings differ in shares.
- [x] Migration `0067_stock_symbol_map.sql`: map a trade symbol to a holding symbol (Trades › ⋯ › Map symbols), for stocks renamed since they were traded. Trades that share an instrument ID are joined without one.
- [x] Sold tab: each fully sold stock's XIRR, amounts bought and sold, and profit, worked out from its trades.
- [ ] **Human:** apply `0065` to `0067` in production (after `0059` to `0064`) **before** pushing: the weekly backup reads the new tables and fails without them, trade imports fail without `0066`, and trades do not load without `0067`.
- [ ] **Human:** [import each portfolio's full trade history](docs/DATA_ENTRY.md#trades), then work through the share warnings.

**Not included:** realized P&L, tax, charges, dividends in XIRR, other brokers' layouts, and fetching trades from Kite.

**Acceptance:** importing the same file twice adds nothing, a stock whose trades match its holding shows an XIRR, and no import changes a holding or net worth.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Free stock price sources are unofficial or break | `PriceProvider` interface, fallback provider, manual price override column, job-failure notification |
| Fund name to AMFI code mismatch | Strict matching; Settings › Data check lists unmatched codes for the owner to fix |
| Supabase free project pausing | Daily jobs + weekly keep-alive |
| Data loss | Weekly encrypted backup, `docs/RUNBOOK.md` restore steps |
| Financial data in a public site | RLS on every table, sign-up disabled, optional Cloudflare Access, no data caching in service worker |
