# AGENTS.md

Instructions for AI coding agents (Claude Code) working on this repo. Read this fully before making changes. Also read `PLAN.md` and the files in `docs/`.

## Project summary
Personal portfolio tracker for ONE login (the owner), with several portfolios under it (for example the owner and the owner's wife; portfolios are labels, not accounts). It tracks Indian mutual funds, stocks (India and US), employee equity (RSUs and ESOPs), savings balances, credit card dues and everyday expenses. Data lives in Supabase Postgres. The site is a static Angular app on Cloudflare Workers (static assets only). Scheduled GitHub Actions load daily NAVs and prices. It replaces an existing Google Sheet and must reach feature parity with it (see `docs/SHEET_MAPPING.md`).

## Tech stack (do not swap without asking)
- Angular (latest stable), standalone components, signals, TypeScript strict mode
- Optimus UI with a Sparked-derived Aura preset in light and dark modes. Tailwind CSS is used for layout utilities.
- Supabase: Postgres, Auth, Row Level Security. Client: Supabase's `@supabase/auth-js` + `@supabase/postgrest-js` (the parts of `supabase-js` the app uses; see `core/data/supabase.client.ts`)
- Charts: Chart.js used directly through the shared `app-line-chart` component
- Jobs and scripts: Python 3.15 (`scripts/`), run by GitHub Actions
- Hosting: Cloudflare Workers with static assets (`web/wrangler.jsonc`; static build, no SSR). The only Worker code is `web/worker/`, which handles `/api/*` (`POST /api/jobs/:job`, "Run now" in Settings, and `/api/kite/*`, which proxies the Zerodha Kite login and holdings for Stocks › Sync from Kite, `/api/indmoney/*`, which signs in to INDmoney with the MPIN and authenticator code the owner types (or takes a pasted token) and reads the US account for US stocks › Sync from INDmoney, and `/api/cams/*`, which queues a CAMS statement request and starts its GitHub job for Mutual funds › Sync from CAMS) and the cron triggers that start the NAV and price workflows; every other path is served straight from the assets. Keep it that small: no data API, RLS stays the authorization layer
- Tests: Vitest for unit tests, Playwright for end-to-end, pytest for scripts

### Optimus UI conventions
- Read the [migration and contributor guide](docs/OPTIMUS_MIGRATION.md) before changing shared UI components or upgrading Optimus UI.
- Feature pages use the shared `DataTable` wrapper. Simple primitives may be used directly.
- Check the official documentation for the installed Optimus UI and Angular versions. Renovate holds major upgrades for approval on its Dependency Dashboard.

## Repo layout
```
/                     config, README, AGENTS.md, PLAN.md
docs/                 design docs (source of truth for behaviour)
supabase/migrations/  SQL migrations (numbered, never edited after merge)
web/                  Angular app
scripts/              Python: NAV/price jobs, snapshot, backup
.github/workflows/    scheduled jobs and CI
```

## Commands (keep this list current)
- Install: `cd web && npm ci` (first time for E2E: `npx playwright install chromium webkit`)
- Dev server: `cd web && npm start` (http://localhost:4200)
- Dev server on the local database: `cd web && npm run db:start` (starts the local Supabase stack in Docker and ensures the user `test@portfolio-tracker.com` with sample portfolios), then `npm run start:local` (http://localhost:4300) and sign in as that user. Stop the stack with `npm run db:stop` (data is kept). `npm run local:user -- other@example.com [--seed]` adds more local users. Magic-link emails land in Mailpit at http://127.0.0.1:54324. Uses `env.local.ts` and the `local` build configuration, so it can run next to `npm start`. With `--seed` (as `db:start` does) the user also gets sample holdings, cards, bills, prices and 200 days of history, added only if that user has none.
- Unit tests: `cd web && npm test` (Vitest, single run, then the Worker's tests via `npm run test:worker`; `npm run test:watch` to watch the app's). `npm run test:coverage` also fails if `core/calc` coverage drops below 90% (CI runs this one; HTML report in `web/coverage/`). `npm run test:sonar` writes lcov for all of `src/app` for SonarQube (CI only runs it when `SONAR_TOKEN` is set)
- E2E: `cd web && npm run e2e` (`E2E_COVERAGE=1` also records Chromium code coverage into `web/coverage/e2e/lcov.info` for SonarQube; CI sets it; Playwright: Chrome at 390x844 and 1440x900, and WebKit as an iPhone 15; `npx playwright test --project=iphone` runs only the iPhone pass). Requires the local database (below). It starts its own server on port 4310 (`e2e/support/port.ts`; `local` build configuration, `env.local.ts`) and never reuses one, so it can run while `npm start` (4200) or `npm run start:local` (4300) is open, and never touches production. Sign-in uses a real magic link read from the local Mailpit. Runs in parallel (half the CPU cores locally, with at most three WebKit workers on macOS); while iterating, `--project=desktop` or a single spec file is faster. Run one suite at a time because separate invocations share the same worker accounts and local server.
- E2E TypeScript check: `cd web && ./node_modules/.bin/tsc --noEmit -p tsconfig.e2e.json`. This project includes `e2e/` and `playwright.config.ts` with Node types, separate from the browser app's TypeScript config.
- App icons: `cd web && node scripts/make-icons.mjs` re-renders `public/icons/` (PNGs are committed)
- Lint and format check: `cd web && npm run lint` (ESLint + Prettier check); fix formatting with `npm run format`
- Build: `cd web && npm run build` (output `web/dist/portfolio-tracker/browser`; `postbuild` writes Cloudflare's `_headers` with the CSP and scans the output for secrets). Cloudflare Workers Builds builds it from `web/` with `npm ci && npm run build` (Node from `web/.node-version`) and deploys with `npx wrangler deploy` (`web/wrangler.jsonc`). Preview the production build locally with `npx wrangler dev` in `web/`
- Worker locally: copy `web/.dev.vars.example` to `web/.dev.vars` (git-ignored; Supabase values from `npx supabase status`, a test GitHub token), `npm run build`, then `npx wrangler dev` in `web/` (port 8787). `npm start` and `npm run start:local` proxy `/api` there (`web/proxy.conf.json`). E2E stubs `/api` instead.
- Secret scan of the build: `cd web && node scripts/check-bundle-secrets.mjs dist` (`npm run build` runs it in `postbuild`, and CI again after the build; fails on an `sb_secret_` key or a service-role JWT)
- Environment: `web/scripts/set-env.mjs` runs before start/build/test/lint and writes the git-ignored `web/src/environments/env.ts` from `NG_APP_SUPABASE_URL` and `NG_APP_SUPABASE_ANON_KEY`. It reads the process environment first, then `web/.env`, then the repo-root `.env`. It refuses a service-role/secret key and fails on a Cloudflare build (`WORKERS_CI` or `CF_PAGES`) if the Supabase variables are missing.
- Local database: `cd web && npm run db:start` / `npm run db:stop` (Docker required). After a migration change, or to wipe local data, run `npm run db:reset` (local only: re-applies `supabase/migrations/` and recreates the test user).
- Generate DB types: `cd web && npm run gen:types` (from the local database; CI fails if `db.types.ts` is out of date)
- Scripts setup: install uv, then `cd scripts && uv sync --locked` (Python 3.15). Add `--group cams` for browser automation or `--no-dev` to omit test tools.
- Python dependencies live in `scripts/pyproject.toml`. From `scripts/`, use `uv add`, `uv add --dev` or `uv add --group cams` with exact pins. Run `uv lock` after manual edits and commit `uv.lock` alongside the manifest. Keep installs wheel-only.
- Scripts tests: `cd scripts && uv run --locked pytest` (add `--cov --cov-report=xml` for coverage, as CI does for SonarQube; targets the local database; set `TEST_SUPABASE_URL`, `TEST_SUPABASE_ANON_KEY`, `TEST_SUPABASE_SERVICE_ROLE_KEY` to target another project). The backup round-trip test runs only where `age` is installed (CI installs it).
- Restore a backup: `cd scripts && .venv/bin/python -m tools.restore <backup.json.age> --identity <key.txt> [--replace | --owner-email you@example.com]` (shows a plan, asks to type RESTORE; steps in docs/RUNBOOK.md › Restore a backup)
- Import mutual-fund transactions: `cd scripts && .venv/bin/python -m tools.import_cas <original-cams-detailed.pdf> [--portfolio PORTFOLIO_NAME] [--apply]` (one portfolio per PDF; zero-unit positions and their history are included; local PDF parsing; preview by default; `--apply` requires typing `IMPORT`; see docs/DATA_ENTRY.md)
- Fill the mutual fund invested amount on past snapshots: `cd scripts && .venv/bin/python -m tools.backfill_mf_invested [--local] [--apply]` (from `mf_transactions`; preview by default; `--apply` requires typing `BACKFILL`; fills empty days only)
- Run a job against the local database: `cd scripts && .venv/bin/python -m tools.run_local <job>` (`--list` shows the jobs; reads the git-ignored `scripts/.env.local`)
- Copy production into the local database: `cd scripts && .venv/bin/python -m tools.sync_prod_to_local --identity <key.txt>` (takes a production backup, starts the local stack and replaces the local user's data; `--backup <file>` uses an existing backup, `--owner-email` picks the local user)
- Delete GitHub Actions caches CI no longer needs: `cd scripts && uv run --locked python -m tools.clean_caches [--days 5] [--apply]` (needs `gh` signed in; preview by default; removes caches outside `main`, and `main` caches that were replaced or unused; docs/RUNBOOK.md › Everyday tasks)
- Run the queued CAMS syncs: `cd scripts && uv run --locked --group cams python -m tools.cams.sync [--dry-run]` (emails and passwords from Settings › Connections, the rest from the environment; `cams.yml` runs it in GitHub; it saves a preview in `cams_syncs` and never writes holdings; docs/RUNBOOK.md › Set up the CAMS sync job)
- Run a job: `cd scripts && SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... .venv/bin/python -m jobs.fetch_nav` (also `fetch_nps_nav`, `compute_xirr`, `fetch_prices`, `fetch_fa_data`, `snapshot`, `backup`, `keepalive`). Against the local stack, take both values from `npx supabase status` (API URL and service role key). Against production from your machine: `cd scripts && .venv/bin/python -m tools.run_prod <job>` (reads the git-ignored `scripts/.env.prod`, from `.env.prod.example`; asks before running). In GitHub: Actions › the job's workflow › Run workflow. Jobs fetch only the codes and symbols present in the database and identify themselves honestly (never as a browser).

## Hard rules
1. **Security first.** Every table has Row Level Security enabled and an owner policy. Never disable RLS, never add a policy that allows anonymous access. See `docs/SECURITY.md`.
2. **Secrets.** The Supabase service role key is only used in `scripts/` and GitHub Actions. It must never appear in `web/`, in logs, or in git. Never commit `.env`.
3. **Money.** Use Postgres `numeric` for money and units, never floats. In TypeScript keep values as numbers only for display math and round only at the display layer. Format INR with the `en-IN` locale (lakh/crore grouping, e.g. ₹56,74,412). Format USD with `en-US`.
4. **Migrations.** Schema changes only through a new numbered file in `supabase/migrations/`. Never edit a migration that has already been applied. SonarCloud analyzes PostgreSQL migrations with PL/SQL rules: use `AS` for column aliases, and avoid raw newlines inside dynamic SQL string literals (prefer static SQL or single-line string fragments joined with spaces). Repeated string literals are fine: `plsql:S1192` is off for migrations in `sonar-project.properties`. After adding a migration, verify it with the local Supabase migration/tests and review its Sonar findings. Resolve actionable findings in the new migration; for an unavoidable finding, explain why it is intentional instead of editing an applied migration or broadly suppressing SQL analysis.
5. **Keep it light.** No NAV or price history tables: market data is latest-only (see `docs/DATA_MODEL.md`). The owner has requested ledgers for `mf_transactions` (CAMS CAS transaction rows), `pf_entries` (PF passbook), `ppf_entries` (PPF passbook), `nps_contributions` (NPS contributions), `stock_trades` (buys and sells of Indian stocks, kept beside the holdings), `dividends` (dividends received), `insurance_payments` (insurance premiums paid), `expense_entries` (expenses and income, with `expense_categories`, `expense_budgets` and `recurring_expenses`), the US stock ledger (`foreign_trades`, `foreign_wallet_movements`, `foreign_holding_adjustments`), and the employee equity ledger with ESPP. `cams_syncs` is a latest-only staging row per portfolio, not a ledger, and `us_syncs` with `us_sync_holdings` is the latest INDmoney sync only. The one price-history exception, also requested by the owner, is Schedule FA: `fa_prices` and `fa_rates` hold daily closes and USD/INR buying rates per calendar year, the running one included, and only for US tickers held. No other ledgers or history tables without asking.
5a. **Portfolios.** Every holding, savings account, card and employee equity grant belongs to a `portfolio_id`. Totals default to all active portfolios; the portfolio switcher scopes every page.
5b. **Credit cards are monthly.** Bills are one row per card per month (`card_bills`) with a derived status; never store status or a single "pending amount" on the card.
5c. **No invented data.** Never hardcode sample portfolio values in production code. Use fixtures only in tests.
6. **One login.** Public sign-up is disabled. Do not build registration, per-portfolio logins or sharing features.
7. **No Google Sheet import tooling.** The owner loads their own sheet data (see `docs/DATA_ENTRY.md`). Do not write scripts that read the Google Sheet. The owner-requested CAMS CAS CLI is a separate, local-only import and must never read the sheet.
8. **Ask before** adding a new paid service, a new major dependency, or anything that is not free-tier.

## Responsive requirement (applies to every page)
- Mobile first. Must be usable at 360px width and on desktop at 1440px.
- Breakpoints: mobile < 768px, tablet 768 to 1023px, desktop >= 1024px.
- Mobile: bottom navigation bar, cards instead of wide tables for holdings lists, touch targets at least 44px, dialogs become full-screen sheets.
- Desktop: left sidebar navigation, full data tables with sorting, filtering and totals.
- No horizontal page scroll on any viewport. Wide tables scroll inside their own container; long tables too, capped at the viewport height with the header row (and the totals row) pinned.
- Respect `prefers-color-scheme`; support a manual light/dark toggle. Respect iOS safe-area insets.
- Every new page needs a Playwright check at 390x844 and 1440x900, and an entry in `e2e/accessibility.spec.ts` (axe-core, WCAG 2.1 AA, both themes).
See `docs/UI_SPEC.md`.

## UI consistency
- Before building or changing a workflow, compare it with the closest existing screen in the app. Reuse its shared components, theme tokens and layout patterns for dialogs, import previews, tables, mobile cards, actions, and feedback. Extend the shared pattern when related screens need the same change.
- Compare related views side by side on mobile and desktop in both themes. Match spacing, typography, alignment, and control behavior. Choose a distinct treatment only when the workflow has a concrete need, and document the reason in `docs/UI_SPEC.md`.
- Before handing over a UI change, screenshot every affected tab or view (not just the one you changed) at 390x844 and 1440x900, with realistic data including a long list, and compare them side by side. Check that shared controls (search, Filter, Sort, the ⋯ menu, tab strips) sit in the same place on every tab. Checking each screen on its own has missed misaligned toolbars and a tab strip that a long list squeezed away.
- Toolbars of sibling tabs use the same container: the global `.list-tools` / `.list-commands` classes (as `app-list-toolbar` does), with `app-list-filters` and `app-action-menu` grouped in `.list-commands` on the right. Do not put Filter or Sort in a one-off row with its own padding.

## Code conventions
- Standalone components, `ChangeDetectionStrategy.OnPush`, signals for state, `inject()` for DI.
- One feature per folder under `web/src/app/features/<name>/` (page component, service, models, tests).
- Shared UI under `web/src/app/shared/` (`ui/` components and pipes, `layout/` shell and navigation, `format/` pure formatters). Supabase access only through services in `web/src/app/core/data/` (and `core/auth/` for sessions), never directly in components; ESLint enforces this.
- Use the shared `DataTable` wrapper for feature tables. When a row must open details, enable `rowClickable` and handle `(rowOpen)`; the wrapper provides row clicks. Include a native button in the row for keyboard activation and give it a visible keyboard focus ring.
- In component/page unit tests, provide mocks or fakes for injected data/auth services in `TestBed`. Do not instantiate real services that connect to Supabase or other external systems unless the test explicitly configures those dependencies.
- Calculation logic (value, P&L, day change, XIRR if added) lives in pure functions in `web/src/app/core/calc/` with unit tests.
- Do not nest ternary expressions; use `if`/`else` or a small named helper so the branches stay easy to read. ESLint enforces this rule.
- Types for database rows are generated with `supabase gen types typescript` into `web/src/app/core/db.types.ts`. Do not hand-write them.
- Small, readable functions; no `any`; handle loading, empty and error states on every page.
- Python scripts: typed, `requests` with timeouts and retries, idempotent (safe to re-run), exit non-zero on failure, never print secrets.
- Commit style: Conventional Commits (`feat:`, `fix:`, `chore:`, `docs:`). One logical change per commit.

## Workflow
0. New session: read the **Status** section at the top of `PLAN.md` first; it says what is built, what is open and what is the owner's. Update it when work lands.
1. Work through `PLAN.md` phase by phase. Tick the checkbox when a task is done and meets its acceptance criteria.
2. Before finishing a phase: run lint, unit tests, build, and (if UI changed) Playwright. Report results.
3. Stop at the end of each phase and summarise what was done and what the human must do next.
4. If something in the docs is unclear or conflicts with reality (for example, a sheet column differs from `SHEET_MAPPING.md`), stop and ask rather than guess.
5. Keep `docs/` updated when behaviour changes.

6. Git: commit locally, one logical change per commit; never push (the owner pushes, and a push deploys the site). End commit messages with the `Co-Authored-By` line the session gives you.

## Gotchas (learned the hard way)
- **E2E says `http://localhost:4310 is already used`:** another E2E run is going, or one that was killed left its server behind. Wait for the run, or stop the leftover (`lsof -iTCP:4310 -sTCP:LISTEN`), and rerun.
- **Magic-link sign-in refused in tests:** Supabase sends one email per address per second; the e2e helper retries with `toPass` (1.5 s apart). Local `otp_length` is 8 to match production; the app accepts 6 to 10 digits.
- **Never point the whole pytest suite at production:** the job tests write market data. Only `tests/test_rls.py` is safe there (it uses throwaway users).
- **Production has no `supabase-js`:** use `core/data/supabase.client.ts` (`auth`, `from`). Realtime and storage are not available; the CSP has no `wss://`.
- **An Optimus UI component not listed in `core/theme/preset.ts` renders unstyled:** add its Aura tokens there when you start using it.
- **Optimus UI loads a component's theme variables only when that component first renders:** custom CSS that uses `--p-inputtext-*` has no border or background on a page without an InputText. Use the shared `--p-form-field-*` variables instead.
- **Sync from Kite must never reach Zerodha from tests:** the shared `page` fixture answers `/api/kite/**` with a 503, so a local `wrangler dev` cannot change results; specs that need Kite connect their portfolios with `connectPortfolios()` and add their own `page.route` (`e2e/stocks-kite.spec.ts`), which takes precedence; the stubbed login URL points straight back at `/stocks/kite-callback`. Kite API secrets live only in Supabase Vault (Settings › Connections), never in `web/src`, `.env` or git.
- **Sync from INDmoney must never reach INDmoney from tests:** the shared `page` fixture answers `/api/indmoney/**` with a 503; `e2e/stocks-indmoney.spec.ts` adds its own route. It never writes at INDmoney, imports holdings (`import_us_holdings`) only for a portfolio without US trades, and for one with trades saves the sync beside them (`save_us_sync`). Totals read `v_net_worth_positions` and `v_net_worth_wallets`; the ledger previews must keep reading `v_stock_positions` and `v_foreign_wallet_balances`, which never include a saved sync. Also: the MPIN, authenticator code and access token stay in the dialog's memory and the request body, never in a URL, storage or a log, and only the Client ID is saved (`indmoney_accounts`, migration `0061`). A sign-in is sent once and never retried, because wrong tries lock the owner out; and an empty or partial answer is never shown as a sale or as zero cash.
- **CAMS job output is public:** the repo's Actions logs and artifacts can be read by anyone. `tools/cams/sync.py` prints step names, investor positions and counts only, with no tracebacks; `cams.yml` must never upload artifacts, and `cams-cleanup.yml` deletes each successful run (it matches the workflow name `CAMS`). A CAMS request is submitted once and never retried, and a CAPTCHA or block is never worked around.
- **Sync from CAMS must never reach GitHub or CAMS from tests:** the shared `page` fixture answers `/api/cams/**` with a 503; `e2e/mutual-funds-cams.spec.ts` connects its portfolios with `connectPortfolios()`, adds its own route and writes `cams_syncs` rows as the job would, so `import_cams_sync` runs for real.
- **Connections are write-only** (`kite_accounts`, `cams_investors`, migrations `0057` and `0058`), one of each per portfolio, and are deleted with it: secrets go to Supabase Vault through `save_kite_account` and `save_cams_investor`, and only the service role can read the CAMS ones (`cams_job_settings`). Both tables stay out of backups and the export, and so does `indmoney_accounts`, which holds no secret and is written directly under RLS.
- **Run now must never reach GitHub from tests:** E2E stubs `/api/jobs/*` with `page.route`; read headers there with `allHeaders()` (WebKit leaves `Authorization` out of `headers()`). The Worker's `GITHUB_TOKEN` is a Cloudflare secret only, never in `web/src`, `.env` or git.
- **GitHub `schedule` is hours late:** NAV and price workflows are started on time by Cloudflare Cron Triggers (`web/worker/schedule.ts`, `wrangler.jsonc` `triggers.crons`, UTC); the snapshot follows the morning NAV run (`workflow_run`). Keep the cron keys and `triggers.crons` in step (`schedule.spec.ts` checks), and stay within 5 Cron Triggers (Workers Free).
- **Tabs vanish above a long list on desktop:** at 1024px+ the report layout makes tab cards a height-capped flex column (`.table-report`, `_report.scss`). A `p-tablist` that is a direct child of `p-tabs` shrinks to nothing when its panel is long; give it `flex-shrink: 0` (see `.holdings-tabs` in `styles.scss`). Pages that wrap the tab list in `.list-tools` are not affected.
- **Console warning NG01354 in dev and E2E** ("ngModel on a form control inside a child component cannot register with the NgForm"): expected. Dialog fields are projected into `app-edit-dialog`'s `<form>`, and pages keep form state in signals, not NgForm. It predates NPS and is harmless; no fix needed.
- **The 30-minute lock lives in the database** (`job_triggers`, `claim_job_trigger`); `COOLDOWN_MS` in `job-trigger.service.ts` must match it.
- **Date fields are Optimus UI DatePicker** (`shared/ui/date-input.ts`), not `<input type="date">`: E2E picks dates with `pickDate()` from `e2e/support/fixtures.ts` (phones cannot type into it). The wrapper removes an invalid `aria-selected` from the day span and sets the Today/Clear text color through the button bar's Optimus UI token. `accessibility.spec.ts` audits the open calendar.
- **Never dismiss a toast with `MessageService.clear()`:** if the pointer leaves the toast while it fades out, Optimus UI shows it again, and it stays up under the pointer. Close it with its own Close button, as `undo()` in `shell.ts` does.
- **A toast under the pointer never goes away, and on phones it covers buttons:** in E2E, call `closeToasts(page)` from `e2e/support/fixtures.ts` before using a button near the bottom after a save. Closing one toast slides the next under the pointer, so closing only the latest is not enough.
- **CSP:** `script-src 'self'` means no inline scripts (critical-CSS inlining is off for that reason). `npm run build` writes `_headers`; check new external origins there.
- **Jobs and price sources:** fetch only codes and symbols present in the database, identify honestly as `portfolio-tracker-jobs/1.0`, never pose as a browser or get around bot checks (Stooq is out for that reason).
- **A new file missing from `git status`:** check `git check-ignore -v <file>`. `.gitignore` rules without a leading `/` match at any depth (an unanchored `data/` once hid new files in `core/data/` and broke the deployed build).
- **No fixed waits in E2E:** never `page.waitForTimeout` (SonarQube flags it, and it is either flaky or slow). Wait on a condition: `expect(...)` on a locator, `expect.poll`, `toPass` for retries, or `animationsDone(page)` from `e2e/support/fixtures.ts` before checking something an Optimus UI animation affects (contrast, scroll position, screenshots; `audit()` and `screenshot()` already call it).
- **E2E runs in parallel:** specs import `test` and `expect` from `e2e/support/fixtures.ts`, not `@playwright/test`. Each worker has its own users (`OWNER_EMAIL` and the others end in the worker's slot, from `TEST_PARALLEL_INDEX`) and starts signed in as its own owner. Rows every user shares (market data, `job_runs`, `job_triggers`): give each spec its own scheme codes and symbols, and wrap a test that deletes or rewrites shared rows in `exclusive()` (a lock across workers; see `sharedRowsTest` in `settings.spec.ts`). Clear only your address in Mailpit, never the whole inbox.
- **E2E portfolio resets include precomputed XIRR:** use `seedPortfolios()` when rebuilding a test user's portfolios. It deletes the owner's `mf_xirr` and `nps_xirr` rows before the portfolios because the `all` rows have no portfolio foreign key and would otherwise survive the cascade and collide with the partial unique indexes. Expense categories and stock symbol mappings belong to the login, not a portfolio, so it deletes those too.
- **Fixed dates in E2E:** `page.clock.setFixedTime()` after signing in, with a past date. A clock ahead of the real one makes the session look expired (`e2e/expenses.spec.ts`).
- **The owner's data never goes in git, logs or chat:** tools print counts, not rows; decrypted backups stay out of the repo. Documentation, examples and test fixtures use clearly fictional tickers and company names such as `SMPL` and `Sample Networks`, never the owner's real holdings.

## Definition of done (every task)
- Works at mobile and desktop widths
- Loading, empty and error states handled
- Every change must be verified with the relevant unit tests and Playwright E2E tests at both required viewports; run the full suites when the change has broad impact
- No lint errors, no TypeScript errors, unit tests and E2E tests pass. If a required check cannot run, state exactly which check was skipped and why; never describe the change as fully verified
- RLS verified for any new table or view
- No secrets in the diff
