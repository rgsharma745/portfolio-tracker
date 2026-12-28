# PLAN.md: Implementation plan

Goal: replace the Google Sheet "Portfolio" with a secure, free, responsive website (desktop and mobile) backed by Supabase, with daily automatic NAV and price updates.

Legend: `[ ]` todo, `[x]` done. **Human** = a task only the owner can do. Stop at the end of every phase for review.

## Status (update this when work lands)
_Last updated 28 Dec 2026._
- **[Security audit hardening](docs/SECURITY.md):** the 28 Dec audit found no vulnerabilities. Its hardening notes are applied: size-limited downloads, a stricter backup repo check, pinned checksums for `age` and the Supabase CLI, a secret scan in every build, and tighter checks on the Kite login address, job links, the CAMS sender and restored portfolios. No migration needed. **Human:** after pushing, run Actions › Backup once to check the new privacy check and `age` install.
- **[Insurance](docs/UI_SPEC.md#insurance):** a page under Savings & retirement lists life, health, vehicle and other policies with cover, premiums and the next due date. Mark paid saves the payment and moves the date forward; each policy lists its payments, and past premiums can be filled in. Net worth and snapshots are unchanged. **Human:** apply migrations `0055_insurance_policies.sql` and `0056_insurance_payments.sql` in production before pushing; without them the Insurance page, the weekly backup and the JSON export fail.
- **[Backups in a private repo](docs/RUNBOOK.md#backups):** the weekly encrypted backup is committed to `portfolio-tracker-backups` instead of a workflow artifact, which GitHub deleted after 3 days. Live since 27 Dec 2026: the first backup arrived and the owner restored a backup into the local database.
- **[Reversed fund purchases](docs/DATA_MODEL.md):** XIRR counts the money a reversed purchase returned, and an import updates a transaction whose type changed instead of adding it again. **Human:** before pushing, run the duplicate check in [the runbook](docs/RUNBOOK.md) in production.
- **[Category allocation](docs/DATA_MODEL.md#category-allocation):** Mutual funds › Allocation splits the current value by AMFI group and category. **Human:** needs migration `0050_mf_category.sql` and one Fetch NAV run in production; until then every fund is Not classified.
- **[Long-term and short-term units](docs/DATA_MODEL.md#long-term-and-short-term-units):** a fund's dialog shows the units held, the profit or loss and the estimated tax for each term, by fund type. **Human:** apply migrations `0050_mf_category.sql` and `0052_portfolio_tax_slab.sql` in production, then push; run Fetch NAV once and set each portfolio's tax slab in Settings.
- **[Stamp duty on fund purchases](docs/DATA_ENTRY.md):** CAMS imports save the exact duty on each purchase, so costs, P&L, XIRR and invested totals use the full amount paid. **Human:** apply migration `0051_mf_stamp_duty.sql` in production, push, then import a CAMS statement covering your full history once.
- **[Fund transactions](docs/UI_SPEC.md#mutual-funds):** a fund's dialog lists its transactions in a table (two-line rows on phones) with units and NAV, 10 to a page.
- **[Schedule FA](docs/DATA_ENTRY.md#schedule-fa-for-the-income-tax-return):** a page under Investments lists the US stocks, RSU, ESOP and ESPP lots held in a calendar year and downloads them as the Table A3 CSV. Past closes and SBI rates are fetched on demand. **Human:** apply migration `0049_schedule_fa.sql` in production, then push; run Fetch prices and rates; review the company details; compare the rows with the broker statement and check the file with a tax adviser before filing.
- **[Indian and US stock history](docs/UI_SPEC.md#overview):** Overview › History charts Indian Stocks and US Stocks separately, beside All Stocks. Days before the change were stored combined; Indian Stocks includes them and US Stocks starts after them. Mutual Funds, Indian Stocks, US Stocks and ESPP also draw an Invested line from the next snapshot. NPS draws one for past days too, from its dated contributions (no migration needed). **Human:** apply migrations `0046_us_stock_snapshots.sql`, `0047_india_stock_snapshots.sql` and `0048_snapshot_invested.sql` in production immediately before pushing ([why](docs/RUNBOOK.md#earlier-schema-and-backups)). Then optionally run `tools.backfill_mf_invested` to fill the mutual fund line for past days ([steps](docs/RUNBOOK.md)).
- **[Design audit fixes](docs/UI_SPEC.md):** Dialogs ask before discarding changes, and phone Back closes the open dialog or sheet before leaving the page. Data check items open the form that fixes them. Current value is no longer coloured by P&L, and More is highlighted for the pages behind it. Mark paid offers Undo, overdue bills are labelled Overdue, and load errors blame the connection only when it is the cause. The fund and stock tables fit at 1440px with plan, company and date on second lines, phones can switch holdings to compact rows, and desktop text is never below 12px. Settings has a direct export button. **Human:** after deploying, check Back and the swipe-back gesture on a real iPhone; tests use WebKit on the Mac.
- **[INDmoney dividends in the US wallet](docs/DATA_ENTRY.md#us-stock-wallet-and-trades):** US stocks › Wallet › Import dividend CSV reads the same INDmoney file as Dividends and credits the USD after tax. No migration needed. INDmoney's "after Tax" columns hold the tax itself, so both imports now take it off the dividend. **Human:** correct the dividends imported before this fix (their tax and after-tax amounts are swapped).
- **[INDmoney dividend import](docs/DATA_ENTRY.md#import-dividends):** Dividends › ⋯ › Import CSV also reads INDmoney's US dividend report and saves its exchange rate and after-tax amounts. **Human:** apply migration `0053_dividend_after_tax.sql` in production before pushing; without it, saving any dividend fails.
- **[Dividend CSV import](docs/DATA_ENTRY.md#import-dividends):** Dividends › ⋯ › Import CSV reads the app's template or Zerodha's dividend report, previews the rows and skips dividends already saved. In every import preview, rows keep the file's order and a tick box on each row decides whether it is imported. The page also reads past the API's 1,000-row limit. **Human:** preview a real Zerodha report before importing it; only its header row has been confirmed, not its date or amount format.
- **Sign-in code:** Login shows one box per digit, with paste and one-time-code autofill. App-lock PINs stay masked.
- **Sign-in email:** The template uses presentation tables and inline styles for the sign-in button and copyable code. **Human:** paste `supabase/templates/magic_link.html` into Supabase › Authentication › Emails › Magic link and save.
- **Python dependencies:** Jobs, CAMS and tests share `scripts/uv.lock`. Run `uv sync --locked` in `scripts/` for development and add `--group cams` for browser automation.
- **[CAMS statements requested by hand](docs/DATA_ENTRY.md#sync-from-cams):** Sync from CAMS starts at I'll request it myself: the owner fills in the CAMS form and the job only looks for the email. CAMS did not confirm the last five requests made from GitHub (25 and 27 Dec); Request it for me remains available on both runners. **Human:** apply migration `0054_cams_manual_request.sql` in production, update the server's checkout, then push.
- **[Sync from CAMS](docs/DATA_ENTRY.md#sync-from-cams) (Phase 24):** Mutual funds › ⋯ › Sync from CAMS requests a statement through a GitHub Actions job, then shows a preview to import. A real request from GitHub's runners succeeded, so a Linux server is optional: each request chooses GitHub Actions or My server under Run on, and each job works only on its own. **Human:** apply migrations `0043_cams_check_sooner.sql`, `0044_last_sync_settings.sql` and `0045_cams_runner.sql` (those not applied yet), push, add the Cloudflare text variable `CAMS_INVESTORS` ([runbook](docs/RUNBOOK.md#set-up-the-cams-sync-job), step 7), then compare the waiting preview with the CAMS PDF before importing.
- **Job history:** Each recorded job prunes `job_runs` older than 72 hours across all jobs. The first run after deployment clears the backlog.
- **[Desktop density](docs/UI_SPEC.md):** desktop at 100% browser zoom now matches the old 80% zoom view. Sizes in `web/src` are in `rem` and follow one root scale; phones, tablets and touch screens are unchanged.
- **Separate stock pages:** Indian stocks (`/stocks/india`) and US stocks (`/stocks/us`) replace the India/US toggle, each with its own navigation entry. The phone bottom bar shows Home, Funds, IN Stocks, US Stocks and More; Cards moved to More. Old `/stocks` links redirect.
- **Last Kite sync:** each Zerodha account's last import (time, portfolio, counts) is stored in `settings` (`stock_sync`; CAMS imports use `mf_sync` in the same way). Indian stocks shows the last sync under Invested as a chip ("Today, 11:04 AM") when one portfolio is selected, and the Sync from Kite dialog shows it per account.
- **Stock import results** (CSV and Kite) now appear in the shared success toast instead of an inline message. The BSE warning in the Kite preview was removed: Kite reports the exchange a holding was bought on, so NSE-listed symbols such as `ARE&M` were flagged wrongly.
- **[Sync from Kite](docs/DATA_ENTRY.md#sync-from-kite-zerodha):** Indian stocks › ⋯ › Sync from Kite logs in at Zerodha and opens the account's holdings in the stock import preview. The Worker (`web/worker/kite.ts`) holds the Kite secrets and invalidates each access token after reading. There is no new table or migration. **Human:** set each Kite app's redirect URL and add the `KITE_ACCOUNTS` secret in Cloudflare ([runbook](docs/RUNBOOK.md#set-up-sync-from-kite-once-per-zerodha-account)), then compare the first sync of each account with Kite's Holdings page.
- **Local E2E performance.** The full suite ran in 1m 56s including server startup and 1m 48s with a warm server on the 12-core Mac, down from 4m 30s. All 159 case names and outcomes matched (150 passed, 9 skipped), with the same 201 screenshot filenames. Playwright reuses worker logins, runs independent audits and stock scenarios in parallel, and shortens local CSS motion. See [local browser tests](docs/RUNBOOK.md#checks).
- **[NPS page redesign](docs/UI_SPEC.md#nps):** each account reads as a statement (self, employer, invested, P&L, value) beside its scheme mix, and phone card amounts stay on one line.
- **[RSU payroll figures](docs/DATA_ENTRY.md#employee-equity):** a vest records the payroll perquisite and tax rate. The INR per USD rate comes from the perquisite, and the actual tax paid is typed by the owner. **Human:** apply migrations `0038_rsu_payroll_perquisite.sql`, `0039_rsu_tax_from_withheld_shares.sql` and `0040_rsu_tax_entered_by_owner.sql` in production before deploying the app.
- **[App lock](docs/DATA_ENTRY.md#app-lock)** adds an optional PIN, Face ID or fingerprint lock after a chosen idle time, per browser. PINs are entered one digit per box. **Human:** after deploying, check Face ID and the number keypad on a real iPhone; tests use a simulated authenticator. See its [limits](docs/SECURITY.md#app-lock).
- Browser tests allow for subpixel rounding in the dividend CSV preview and wait for the reopened PPF account form before entering its name.
- Forms use shared required-field markers, with browser checks for RSU grants, mutual funds and PF entries.
- Sonar reliability: overview date sorting and dividend stock filtering use explicit locale-aware string comparisons.
- Sonar cleanup: numeric figure matching avoids overlapping digit/comma runs, and chart/card code uses the preferred number and Unicode APIs.
- Overview imports are consolidated to remove duplicate-import maintainability findings.
- CI now runs for SQL-only changes; migration guidance covers Sonar's PostgreSQL false positives without changing applied migrations.
- Sonar nested-ternary findings were refactored; ESLint now rejects nested ternaries to prevent recurrence.
- Entry editors keep the original portfolio fixed. Choose a portfolio when adding an entry.
- Overview uses the same mobile summary card for each portfolio and the family total. The component stylesheet budget remains 6 kB for warnings.
- Select and AutoComplete lists fit their controls across the app. Long options wrap, including portfolio and company names. Locked equity grant names remain fully visible.
- Edit dialogs use Optimus UI’s form autofocus on each opening to preserve validation focus after the animation.
- Renovate groups the Supabase CLI pins for CI, type generation, local scripts, tests and the restore instructions. Database types were regenerated with 3.7.0.
- **[Refresh](docs/DATA_ENTRY.md#refresh-and-reload)** checks for a new app version alongside portfolio data and offers Reload when the update is ready.
- **Summary panels** on Dividends, PF, PPF, NPS, Fixed Deposits, RSU/ESOP and ESPP now group figures like Mutual Funds and Stocks.
- **Dividends** shows the All time amount without a count, followed by both financial years in one row on desktop and on the next row on smaller screens. Dividends, PF and PPF omit redundant captions, and PPF keeps its deposit warnings.
- **[Mobile controls](docs/DATA_ENTRY.md#mobile-controls)** place the portfolio picker to the right of the page title. The header uses the selected accent colour, which defaults to emerald. Settings → Theme offers six accent colours saved in this browser independently of light and dark mode.
- **Shared tables** leave extra space between right-aligned numbers and the next left-aligned column.
- **PF → Companies** uses two-column mobile cards with employment dates below, a narrower desktop Company column, sortable tenure and a three-dot menu on each row and card.
- **Typography** uses shared sizes and weights for balances, tables, summaries and supporting text. The browser checks cover the [type scale](docs/UI_SPEC.md#typography) in both themes.
- **[Savings](docs/DATA_ENTRY.md#savings-and-daily-balances)** shows the balance split and sortable account rows. Savings and Overview now show history as a chart without a view switch.
- **Credit cards** uses the shared detail tabs below the summary. **Yearly** shows all 12 statement months, annual totals and a card filter. Select a month to manage its bills.
- **Mobile gestures** disable double-tap zoom while preserving scrolling and pinch-to-zoom.
- [CAMS requests](scripts/tools/cams/README.md) support opt-in Chromium Headless Shell with one startup retry. Verify the dry run on the target server before changing cron.
- **ESPP investment cost** uses the full contribution after tax sales. Apply [migration 0037](supabase/migrations/0037_espp_full_investment_cost.sql) after `0036`. [Example](docs/DATA_ENTRY.md#reconciling-espp-tax)
- **ESPP balances** show confirmed tax across the selected portfolios and company. Unrealized P&L shows the retained share count and cost after tax sales and ordinary sales.
- **ESPP tax** supports salary deduction and sell to cover per purchase. Apply migration `0036` before deploying the app and snapshot job. See [data entry](docs/DATA_ENTRY.md#espp).
- **[Overview](docs/UI_SPEC.md#overview)** leads with Net worth and a smaller 1 Day Change. Daily contributors includes listed RSU/ESOP and ESPP shares. History shows a chart of six months of net worth by default, with the change and date above it. Allocation filters the linked breakdown. See the [owner guide](docs/DATA_ENTRY.md#reading-overview) and [calculation rules](docs/DATA_MODEL.md#overview-calculations).
- **Overview verification** passed 456 app tests, 19 Worker tests, lint, E2E TypeScript, build, bundle secret scan and the Overview spec on desktop Chrome, mobile Chrome and iPhone WebKit. Employee equity and ESPP scenarios passed after the daily movement change. The earlier redesign passed light and dark accessibility audits. The full Playwright suite was not rerun for the final caption adjustment.
- **[Credit cards](docs/UI_SPEC.md#cards-monthly-bill-management)** shows billed, paid and pending totals for the selected statement month. The [owner guide](docs/DATA_ENTRY.md#credit-card-bills) covers bill creation, partial payments and how monthly totals relate to the all-month balance.
- **[Table and toolbar changes](docs/TABLE_CHANGES.md)** — SIP & Redemptions, Dividends, PF, PPF, NPS, RSU/ESOP and ESPP share short tab underlines, framed tables and separate mobile cards. Desktop holdings and report panels fit short tables with 16px bottom padding. Long lists scroll inside the panel.
- **[Shared actions](docs/UI_SPEC.md#shared-actions)** groups page and section commands under the same ⋯ button on mobile and desktop, including holdings, ledgers, reports, savings, deposits, cards, employee equity and Settings export.
- **[Shared sorting and filtering](docs/UI_SPEC.md#shared-sorting-and-filtering)** uses one bar with a centered desktop popup and a mobile bottom sheet across holdings, reports, equity and monthly SIP activity. Filter, current sort and ⋯ stay together beside search or tabs on wide lists and below them on phones. Chips show active filters and custom sorting. Remove a chip to reset that choice, then select Apply to save the changes. Clear All immediately restores the list’s default filters and sort and closes the sheet.
- **[Dividends, PF and PPF](docs/REPORTS.md)** share the Stocks and Mutual Funds layout, with text and dates aligned left and numbers aligned right. Selecting a dividend year opens By stock directly. The guide covers tab actions, summary rows, shared filters and sorting, PF company alignment and regression checks.
- **CAMS imports:** Overlapping statements now match transactions across description spacing changes, including rows imported with older keys. Existing duplicates require separate reconciliation.
- **Migration reference:** [Optimus UI and Sparked changes, contributor conventions, and rollout](docs/OPTIMUS_MIGRATION.md).
- **SIP & Redemptions:** Monthly can show a financial year or a calendar year, with a separate year selection and subtotal for each.
- **Header and drill-downs:** Top-bar titles are more compact. Dividend year rows use the same chevron as SIP periods.
- **Detail tabs and actions:** Reports and equity use shared tab styling and toolbar spacing. Filter and sort share a control group with the actions menu immediately to its right.
- **Shared controls:** Closed holdings and ledger duplicate choices use Optimus checkboxes. Equity notes and holdings filters use Optimus controls.
- **Manual prices:** The Market dropdown uses Optimus UI.
- **Write confirmations:** Successful adds, edits, and deletes show dismissible Optimus toasts across the tracker. Validation and operation errors appear inline.
- **Optimus equity and import controls:** RSU/ESOP and ESPP use themed dropdowns and brief save/delete notifications. The stock CSV picker supports drag and drop and preserves local preview before import.
- **Overview History controls:** The Asset dropdown is available at every viewport, with the range buttons beside it when space allows.
- **Earlier Overview layout** used three summary cards. The current dashboard keeps card dues on Credit cards and deducts them from net worth.
- **Sparked tables:** Shared tables use Aura table surfaces, dividers and visible sort indicators. Numeric headings align with values, and tables keep their pinned headers, totals and mobile cards.
- **Sparked desktop shell:** The sticky top bar spans the viewport and contains the logo and sidebar toggle. The inset navigation sits beneath it. The desktop holdings and SIP tables account for the header height when sizing their scroll regions.
- **Optimus UI and Sparked:** Optimus UI replaces PrimeNG. Sparked supplies the visual patterns for the shell, shared controls, dashboard and sign-in. The production build no longer consumes a UI license key. Lint, TypeScript, unit and Worker suites, and the production build and secret scan passed. All applicable Playwright cases passed across the full run and targeted reruns, including axe audits on three browser projects and the 360px overflow checks.
- **NPS account actions:** Account summaries precompute whether an account has holdings. The Update units button uses that flag and still opens the selected account's schemes.
- **Equity dialog and filter state:** Dependent signals reset drafts, errors and delete confirmation when an editor reopens. Equity grants and ESPP offerings stay selected after a refresh when they are still available.
- **Button contrast:** The Aura preset sets the danger text-button color, and DatePicker scopes the secondary text-button token to its button bar. Accessibility checks exercise Today, Clear and Delete at rest, on keyboard focus, and on desktop hover in both themes.
- **Shared table styles:** PrimeNG pass-through hooks attach the app's scroll, header and totals styles. Overview highlights the Current column by identity.
- **Autocomplete:** The shared suggestion field uses PrimeNG's native length-limit input. The Dividends browser test covers the character limit, typing a search prefix, and selecting a suggestion.
- **Database documentation:** The schema inventory, data flow and foreign equity access rules reflect migrations through `0035`. [Data model](docs/DATA_MODEL.md#foreign-equity)
- **US wallet summary:** Holdings shows total deposited and available cash in USD or INR. Wallet shows net movement and dividend totals. INR cash uses the latest USD/INR quote.
- **US adjustment storage:** Migration `0035` removes the split ratio and manual invested columns. Historic splits become exact quantities effective before trades, and remaining cost comes from the trade ledger.
- **US quantity overrides:** The holding editor changes share count and keeps the remaining FIFO cost and commissions. Apply migration `0034` before `0035`.
- **US holdings commissions:** Holdings show invested principal and remaining buy commission separately in USD and INR. P&L uses both. Apply migration `0033` before deploying.
- **US dividend exchange rates:** Edit or clear a dividend’s credit-date USD/INR rate from the Wallet. Rated net dividends contribute to the portfolio’s weighted INR funding rate. Apply migration `0032` before deploying.
- **US extended-hours prices:** Scheduled and manual price refreshes use Yahoo Finance's latest available regular, pre-market, after-hours or Blue Ocean ATS overnight quote, with the daily chart as a fallback.
- **US Stocks INR cost:** the ₹ (INR) view uses each portfolio’s USD-weighted wallet deposit rate for invested cost and average price. Market value uses the latest USD/INR quote.
- **US Stocks tabs:** Holdings, Wallet, and Trades are tabs in one card below the summary (which stays the same for all three), and the open tab is kept in the address (`?view=`). Wallet movements, dividend credits and trades have Filter (financial year, type, stock, side) and Sort.
- **US wallet dividend import:** Wallet imports broker dividend statements with gross, tax and net USD amounts. Net credits flow into available cash, Overview and snapshots. Apply migration `0031` before deploying.
- **US holding edit history:** Backup and restore include recorded overrides. Apply migration `0030` after `0029` before deploying.
- **Stored US holdings:** Migration `0028` stores US positions in `foreign_holdings` and backfills existing trades. Trade writes reconcile positions in the same database transaction. Stocks, Overview, price discovery and snapshots read the stored positions. Restore rebuilds them from the trade ledger. Apply `0028` before deploying.
- **Stock UI consistency:** Indian holdings, US wallet and US trade imports share the same picker and preview design. US ledger panels use the stock table and mobile card treatments. `AGENTS.md` requires new workflows to follow and compare with existing UI patterns.
- **US equity ledgers:** Stocks › US records wallet movements and trades, with CSV previews and FIFO holdings. Overview and daily snapshots value remaining USD separately. Apply migration `0027` before deploying the app and jobs. Each portfolio with existing US holdings starts fresh through an explicit preview and confirmation. See [Data entry](docs/DATA_ENTRY.md#us-stock-wallet-and-trades).
- **Indian stock import:** Stocks previews broker CSV holdings as a desktop table or mobile cards. It adds new NSE symbols and updates matches in one active portfolio. For existing holdings absent from the file, choose Keep or Delete individually. The Portfolio field centers its text and chevron, and the dismissible import result appears below the import controls. Apply migration `0026` before deploying the revised importer. See [Data entry](docs/DATA_ENTRY.md#import-indian-stock-holdings).
- **CAMS automation:** Linux CLI for mailback requests and Gmail import, with dry runs, protected local state and cron setup. A live headed Chrome dry run dismissed the announcement and reached a ready form with dummy values. Local Chrome playback can use an optional action delay. Email import scopes writes to the configured portfolio and its owner. Timestamped CLI logs show browser progress, Gmail checks, PDF validation and database write counts. Startup errors identify common Linux configuration, browser and Gmail failures. The confirmation matcher uses the observed CAMS wording and accepts the email and reference number supplied with each response. Automated live submission still needs verification.
- **SIP & Redemptions:** Read-only CAMS report with monthly, calendar-year and financial-year totals for SIP purchases, cash redemptions and switch-outs. Each period opens a portfolio and fund-and-folio breakdown. On desktop short tables end at the last row and longer tables scroll inside the available space below the toolbar. The period breakdown scrolls in one pane with the Close button visible and uses aligned amount columns on desktop and compact folio rows on phones. The SIP total includes both regular and SIP purchases and excludes unambiguously matched same-day reversals. The report workflows and light- and dark-theme accessibility audits passed in desktop Chrome, mobile Chrome and iPhone WebKit.
- **Mutual-fund realized P&L:** SIP & Redemptions shows separate realized gains or losses for redemptions and switch-outs. The P&L columns follow both proceeds columns on desktop, and phone cards show P&L in a separate footer. FIFO uses the full imported ledger before period filtering, and each folio has an expandable cost breakdown. Incomplete basis is flagged.
- **SIP dialog verification:** The scroll fix in `9dbc1c3` passed all six SIP & Redemptions Playwright checks, lint, type checks, 448 unit tests and the production build. The dialog regression checks that scrolling reaches the final folio and keeps Close visible at a 640px viewport height.
- **Holdings layout:** Stocks and Mutual Funds use dedicated desktop columns for position, pricing and return data. Phone cards show the full name, a labeled balance panel, position details, and P&L and 1 Day Change in the footer. Portfolio appears as a table column or a card heading tag in All portfolios. Cards align stock average price and fund NAV and XIRR on the right. Quote issues open from a warning icon next to the name, and desktop holdings panels fit their rows and scroll internally when needed.
- **Holdings verification:** The table-height change in `59a59d5` passed lint, type checks, 443 unit tests, the production build, and all six Stocks and Mutual Funds Playwright checks. Desktop coverage includes the bottom margin at 900px and 1080px viewport heights and internal keyboard scrolling with the header pinned.
- **Mobile safe areas:** The utility row has extra clearance on phones with a top safe-area inset, and the app name uses the primary text color. The bottom navigation hides while the on-screen keyboard is open and returns on dismissal.
- **Mobile text entry:** Sign-in fields, search, and editors use at least 16px on phones to prevent iOS Safari focus zoom.
- **Balances-first UI preview:** Grouped navigation, visible mobile portfolio scope, a Networth summary, streamlined Mutual Funds filters, and a dues-first Credit Cards layout are ready for local visual review. Extend the page layouts after the owner reviews the preview.
- **Preview follow-up:** Page titles are distinct from the phone wordmark. The portfolio picker opens beside its trigger on desktop and mobile. The Overview balance rows are full-width links. The desktop sidebar can collapse to icons and remembers the choice on the device.
- **Audit hardening:** Migration `0024` pins the remaining privileged database functions to an empty search path. CI pins the Gitleaks image, and scheduled workflows allowlist job modules and pass only the two Supabase secrets they use.
- **Security audit fixes:** Migration `0023` prevents signed-in clients from releasing Run now cooldowns. Failed dispatches show the retry time in Settings. Yahoo ticker paths are encoded and restore owner IDs must be valid UUIDs.
- **PPF and NPS tabs:** The account filter scopes both pages, and Add account records the first PPF investment or NPS scheme. PPF has Yearly balances and Passbook tabs. NPS shows filtered account details above Schemes, Yearly contributions and Contributions, with one Add contribution action.
- **CI E2E:** The shell test covers every current navigation destination, including separate RSU/ESOP and ESPP pages. The PF test uses a same-day exit for its newly created company, avoiding a November date cutoff.
- **CI path filters:** GitHub Actions skips CI for documentation-only changes. SQL migration changes run the full checks and Sonar analysis.
- **ESPP overview split:** Overview and History show ESPP holdings (delivered shares plus pending purchases) separately from ESPP Wallet cash, using the snapshot columns already introduced by migration `0022`.
- **Equity snapshot split:** migration `0022` renames the former combined equity snapshot value to RSU/ESOP and adds a delivered ESPP share value. New snapshots and Overview history keep RSU/ESOP and ESPP separate without changing the live equity ledgers.
- **Equity navigation split:** the combined Employee Equity view is now separate RSU/ESOP and ESPP pages. Both use tab navigation; their totals and sale lot selectors are isolated by type. Overview also presents RSU/ESOP and ESPP separately without changing the equity data model.
- **Precomputed XIRR:** Mutual fund and NPS XIRR (`all`, `portfolio`, and `position`/`account` scopes) are now computed by `scripts/jobs/compute_xirr.py` after every NAV refresh in `.github/workflows/nav.yml` and stored in `mf_xirr` and `nps_xirr` (migration `0020_precomputed_xirr.sql`). The frontend reads the precomputed values instead of solving XIRR at runtime.
- **PF company details:** Provident Fund separates company summaries and passbook entries into tabs, with contextual actions and filters directly under the tab row. Companies are created independently from wage and interest entries, record employment start and optional exit dates, and exited companies keep their history without offering new entries.
- **PF mobile readability:** Companies sort with active employment first, then by latest exit and start dates; started and exited dates share one treatment. Mobile passbook cards are fixed to contribution-date descending and separate wage month, company, credited date, employee, employer and Pension (EPS) rows; amounts stay on one line.
- **E2E XIRR fixtures:** The shared portfolio reset now deletes owner-wide precomputed MF and NPS XIRR rows before rebuilding portfolios, preventing unique-index collisions between specs. The accessibility fixture seeds its expected position XIRR. Lint, E2E TypeScript and 18 affected Playwright checks passed across desktop Chrome, mobile Chrome and iPhone WebKit, including both accessibility themes.
- **Overview table refinement:** Investment and savings balance groups use quiet header bands and roomier ledger rows. The portfolio summary emphasizes current value, groups P&L with its rate, strengthens the family total and uses a labelled two-column metric grid on phones. Lint, 355 app tests, 17 Worker tests, the production build and all three Overview browser checks passed. The signed-in accessibility audit passed in both themes and all three browser profiles after correcting the light-theme gain-percentage contrast.
- **History controls:** Overview and Savings show history as a chart with five date ranges. On phones, the Overview range buttons share a row below the asset picker. The ESPP wallet option is named “ESPP Wallet”.
- **Mobile Select alignment:** Every PrimeNG Select now keeps its label and dropdown icon vertically centred inside the shared 44px mobile touch target. The fix is global, including Overview History and dialogs such as Mutual Funds › Add fund, rather than a page-specific override. Mobile Chrome and iPhone MF/Overview checks and the dialog accessibility suite passed.
- **Light-theme refinement:** A cooler canvas separates white panels from the page background. Shared table headers and totals use distinct bands with stronger dividers. Dividends groups tabs, controls and results on a panel.
- **Phase 21 (verified locally, 29 Nov 2026):** Shared UI uses distinct canvas and panel surfaces, aligned gutters and visible current-page markers. Overview has lighter balance panels, signed day changes and grouped disclosures that start closed. Individual pages received balance, holdings, ledger and form refinements. Lint, TypeScript, 354 app tests, 17 Worker tests, the production build and the bundle secret scan passed. Playwright passed 102 tests with three expected skips. The signed-in pages fit all five documented widths with synthetic data in both themes.
- **Built and live through Phase 20.** The owner confirmed that Supabase migrations `0014`–`0019` are applied in production and that the Employee Equity and ESPP changes are deployed. The app runs on Cloudflare Workers and deploys on push to `main`. Cloudflare Cron Triggers start the GitHub Actions jobs (Phase 15). Weekly encrypted backups can be restored with `scripts/tools/restore.py`.
- **Overview:** Investments and Savings and dues appear in separate panels. A compact 1D badge shows daily changes below mutual fund, stock and NPS balances. History, Allocation and By portfolio start collapsed. History offers separate mutual fund and stock views.
- **Checks:** the latest Overview refinement passed lint, the production build and all three Overview browser tests (desktop Chrome, mobile Chrome and iPhone WebKit). The preceding panel redesign also passed 359 app unit tests, 17 Worker tests and nine Overview and accessibility browser checks. Phase 18 verification included lint, 357 app unit tests + 17 Worker tests, 275 pytest, production build and bundle secret scan; Overview, Mutual Funds and Cards E2E on mobile Chrome, iPhone WebKit and desktop Chrome; axe WCAG 2.1 AA for every page and dialog in both themes. Shared accessibility improvements cover chart data, form errors, keyboard table scrolling and navigation bypass. Previous full E2E suite: 99 tests (3 skipped). Lighthouse on the live site: 99–100 performance, 100 accessibility and best practices (SEO low on purpose: `noindex`). Security checklist in `docs/SECURITY.md` complete except the restore rehearsal.
- **Phase 11 (live, 6 Nov 2026):** Run now for NAVs and prices from Settings › Job runs, via a Cloudflare Worker at `/api/jobs/:job` with a 30-minute lock in Supabase. Migrations 0002 and 0003 applied to production; Worker token and variables set; More sheet redesigned as square tiles.
- **Phase 12 (live, 7 Nov 2026):** PF (provident fund) page, Overview PF card, allocation and history. Migrations 0004–0006 applied to production and the owner's PF data loaded (wage month Jan…Dec + wage year, transaction date on every row). Every date field is now the PrimeNG DatePicker (`app-date-input`). Workflow schedules are written in IST (`timezone: Asia/Kolkata`); CI caches Playwright browsers.
- **Phase 13 (live, 7 Nov 2026):** PPF page (investment and interest per financial year, ₹500 to ₹1.5 lakh limits flagged), Overview PPF card, allocation and history. Migration 0007 applied to production and the owner's PPF data loaded. `.gitignore` now ignores only the root `data/` (the old rule also hid new files in `web/src/app/core/data/`).
- **Phase 14 (live, 8 Nov 2026):** NPS page (Tier I: units per scheme E/C/G/A, self and employer contributions, per financial year, XIRR), daily NPS NAV job (NPS Trust, Protean fallback; runs inside `nav.yml`), Overview NPS card, allocation and history. Migration 0008 applied to production and the owner's NPS data loaded; value, per-year contributions and XIRR checked against the NPS statement (8 Nov 2026). Stat cards in a row now share one height on every page; allocation-bar labels meet 4.5:1 on every colour; the Overview note's link is underlined. PPF's per-year table dropped its Room left column (room left stays on the top card) and its phone cards list investment and interest on separate lines.
- **Phase 16 (live, 8 Nov 2026):** Fixed deposits page (maturity amount, days left with a term progress bar, matured and maturing-soon tags), Overview FD card, allocation and history. Migration 0009 applied to production and the owner's FDs added. The shared edit dialog's red Delete button now meets 4.5:1 in light mode.
- **Stocks mobile cards (live, 9 Nov 2026):** laid out like a broker's holdings card: `Qty. · Avg.` with the P&L %, the symbol with the current value in the P&L colour, `Invested` with `LTP` and today's %. Desktop shows `Qty:` instead of `sh`.
- **Maintenance (live, 9–10 Nov 2026; updated 17 Nov 2026):** Node 26 LTS for the Cloudflare build and CI (`web/.node-version`); its npm 11.20 skips dependency install scripts until approved, which the build does not need. Refresh shows it is working (the icon spins while data loads; `RefreshService.busy`). The standard day-change label is "1 Day Change" (`1 Day Change: +₹144` inline; the Stocks CSV keeps `Today`). A late lock read no longer re-enables Run now. Playwright runs in parallel with users per worker (`e2e/support/fixtures.ts`): about 2 min locally instead of 7; on CI (2-core runner, private repo) 2 workers and a 60 s test timeout bring the suite from 12 to 7 min. SonarQube Cloud analysis in CI, report only (`sonar-project.properties`, RUNBOOK › SonarQube), with coverage merged from Vitest, the Playwright run (Chromium, `E2E_COVERAGE=1`) and pytest: about 82% against the gate's 80%. Security findings are fixed in code (plain-http Supabase URLs refused, restore paths checked, backtracking regex replaced, and `tools.run_prod` command argument injection resolved via hardcoded `JOB_MODULES` dictionary lookup breaking the static analysis taint chain). CI caches Playwright's apt downloads and installs age from its release. The reliability findings are fixed too (explicit sort compares, a seeded `reduce`, `Number.NaN`, no async work in service constructors: `AppUpdateService.start()` runs from an app initializer), and E2E no longer uses fixed `waitForTimeout` waits (`animationsDone()`, `toPass` retries). Settings prices-section HTML syntax for USD/INR display corrected.
- **Phase 17 (live, 16 Nov 2026):** Dividends page: India and US dividends (rupees credited, plus dollars for US), tabs for totals per financial year, per stock and the entries, filtered by year (all years by default). Not on Overview. Migration `0010_dividends.sql` applied to production and the owner's dividend data loaded.
- **Phase 18 (live):** Local CAMS detailed CAS importer, idempotent mutual-fund transaction ledger, manual holdings remain editable but are reconciled on the next import, and XIRR by selected portfolio scope and folio. Each CAS PDF maps all its folios to one selected portfolio; CAS imports and manual saves remove folio whitespace. The importer includes closed positions and skips STT, stamp duty and miscellaneous rows. Open positions are shown by default. The Mutual Funds page shows Live XIRR for open positions and XIRR for the full imported history. Folio XIRR is sortable and appears in the desktop XIRR column and below 1 Day Change on mobile. Clicking or activating a fund opens its transaction dialog with the folio number. Closed funds show total invested and total redeemed from their imported trades. Migrations `0011`–`0013` add owner-RLS transaction rows, protect their portfolio assignment and derive Buy/Sell. The owner confirmed the production deployment, migrations and fresh CAMS import. The owner confirmed both portfolio XIRR values and the corrected fund-level XIRR. Fund-level XIRR uses each scheme’s own cash flows, including switches.
- **CI and analysis hardening (20 Nov 2026):** Python dependencies use a hash-locked, wheel-only install with Renovate updates. CI installs npm packages without lifecycle scripts, uses local Playwright binaries, and downloads the versioned Supabase CLI release over HTTPS with its release checksum verified; Renovate tracks the CLI release version. SonarCloud's ignored legacy source/test scope properties were removed; configured exclusions and coverage reports remain. The PL/SQL Data Dictionary warning does not apply to this PostgreSQL project. E2E and Playwright TypeScript files have a Node-aware `tsconfig.e2e.json` and `@types/node`.
- **Phase 15 (live, 8 Nov 2026):** GitHub's scheduled runs started 3–7 hours late, so Cloudflare Cron Triggers (`web/worker/schedule.ts`) now start the NAV and price workflows on time, and the snapshot runs right after the morning NAV run (`workflow_run`). GitHub schedules stay as a fallback.
- **Open, owner only:** apply production migration `0022_split_equity_snapshots.sql` before deploying this snapshot split; in SonarQube Cloud, mark the remaining findings Accept or False positive (Issues page) and revoke the temporary read token; confirm the jobs now start on time (Phase 15); check each FD's maturity amount against its bank receipt and that tomorrow's snapshot shows an FD point in the history chart (Phase 16 acceptance); check the PPF per-year totals and balance against the passbook (Phase 13 acceptance); finish reconciling with the Google Sheet: Mutual funds, Stocks and Savings match (6 Nov 2026); Card dues still to check (Phases 3, 6, 10); check the PF balance and pension against the EPFO passbook (Phase 12 acceptance); rehearse a restore with a real backup (RUNBOOK › Rehearse a restore); test on a real phone; run app and sheet in parallel for 1 to 2 weeks, then retire the sheet.
- **Phase 19 (live):** Employee Equity replaces the RSU page with a ledger for RSU and ESOP grants, vesting, exercises and sales. Confirm grant balances in Overview and check the first production price, snapshot and backup runs after the cutover.
- **Phase 20 (live):** ESPP covers overlapping offerings, payroll wallets, purchases, share delivery, payroll reconciliation and sales. The Employee Equity summary includes delivered ESPP holdings and ESPP sales in scope. Reconciliation of one completed offering against payroll and broker statements remains open. See [the runbook](docs/RUNBOOK.md#employee-equity-and-espp-rollout).
- **History worth knowing:** the GitHub repo was recreated on 5 Nov 2026 (the original stopped accepting pushes); secrets, Renovate and Cloudflare were reconnected. Hosting moved from Pages to Workers static assets. Sign-in emails go through custom SMTP (Gmail App Password) so the template can carry the code; the project sends 8-digit codes.

## Scope
**v1 (this plan):** Overview, Mutual Funds (per portfolio), Stocks (India, US), RSU, Savings, Credit Cards, Settings, auth, daily NAV/price jobs, daily snapshots (history chart), monthly credit card bills, backups, PWA.
**Backlog (v2, do not build now):** Loans, Realized profit, SIP scheduling, Expenses.

## Assumptions (confirm with the owner if any is wrong)
- One login (the owner). No public sign-up. Several **portfolios** (for example Me and Wife) live under that one login; there are no per-portfolio logins.
- Amounts are INR unless the row is a US stock or RSU (USD, converted using a stored USD/INR rate).
- `MF`, `MF2`, `MF3` (and `Stocks`, `Stocks2`, `Stocks3`) are different people's portfolios, not duplicates. They become rows in the `portfolios` table. Default totals are the **family total (All portfolios)**, with a switcher for one portfolio. Confirm names and the Stocks mapping with the owner in Phase 3.
- Mutual-fund transaction ledger is limited to rows imported from the owner's CAMS detailed CAS. Other holdings remain current-state entries and market data is latest-only (see `docs/DATA_MODEL.md`).
- Credit cards are managed monthly: one bill per card per month that can be marked paid.
- Free tiers only: Supabase Free, Cloudflare Workers Free, GitHub Actions Free.

---

## Phase 0: Prerequisites (Human)
- [x] **Human:** Create a GitHub repo (private) and push this folder as the first commit.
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
- [ ] **Human:** load the data (CSV import, SQL, or the app's forms) and compare totals with the Google Sheet. Mapping hints are in `docs/SHEET_MAPPING.md`.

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
- [ ] **Human:** compare the app's totals with the Google Sheet for the same date's NAVs (needs your data loaded and, for live NAVs, the Phase 7 jobs).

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
- [ ] **Human:** manual test on a real phone (install to the home screen, sign in with the code, add and edit a holding, toggle hide amounts and dark mode).
- [ ] Reconcile: compare Overview totals with the Google Sheet for the same day. MF, Stocks and Savings match (6 Nov 2026); RSU and Card dues still to check.
- [ ] Security checklist in `docs/SECURITY.md` fully ticked.
- [x] Write `docs/RUNBOOK.md`: how to restore from backup, rotate keys, add a new fund, fix a failed job. Restore is `scripts/tools/restore.py` (plan, typed confirmation, rollback on failure, `--replace`, `--owner-email` for a new project), tested in `scripts/tests/test_restore.py`.
- [x] **Human:** rehearse a restore once: a real backup into the local database (docs/RUNBOOK.md › Rehearse a restore). Done 27 Dec 2026.
- [ ] **Human:** run both systems in parallel for 1 to 2 weeks, then retire the sheet (keep it read-only as an archive).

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
- [ ] **Human:** after a day live, check that Cloudflare › Workers › portfolio-tracker › Settings lists the four Cron Triggers, that Workers Logs show `schedule: started …`, and that Actions shows NAV at about 08:17 IST (event `workflow_dispatch`) followed by Snapshot (event `workflow_run`).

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
- [ ] **Human:** confirm the grants and held shares are reflected in Overview and verify the first production price, snapshot and backup runs after the cutover.
- [ ] Consider financial-year filtering in a later release.

## Phase 20: ESPP
- [x] Track overlapping offerings, editable purchase dates, pooled and per-offering balances, refunds, carry-forwards and statement reconciliation.
- [x] Record funded and historical purchases, delivery, independent funding and payroll FX, reported payroll gain and tax basis. Reuse the sale dialog.
- [x] Integrate portfolio scope, Overview, latest quotes, daily snapshots, export and encrypted backup and restore.
- [x] Include ESPP holdings and sales in the all-types Employee Equity summary.
- [x] Verify lint, the production build, 353 app tests, 17 Worker tests, 350 Python tests, and 102 browser checks across the full suite and targeted reruns (3 intentional skips).
- [x] **Human:** apply migrations `0018` and `0019` after Phase 19 and deploy the ESPP changes to production.
- [ ] **Human:** reconcile one completed ESPP offering against payroll and the broker.

---

## Phase 21: Visual refresh
- [x] Polish the shared theme, navigation, cards, tables, form layout and states in both themes.
- [x] Refine Overview balances, disclosures and chart.
- [x] Polish each feature page, sign-in and first-run setup using the shared visual language.

**Acceptance:** Chrome and iPhone WebKit checks pass at the supported widths. Both themes meet the existing WCAG 2.1 AA checks. Portfolio scope, privacy, and editing flows continue to work.

## Phase 22: Balances-first UI preview

- [x] Group navigation, surface portfolio scope on phones, and add a direct Cards tab.
- [x] Preview the Networth Overview, streamlined Mutual Funds filters, and dues-first Credit Cards layout.
- [x] Verify lint, TypeScript, 443 unit tests, the production build, the bundle secret scan, and the full Playwright matrix (103 passed, 5 expected skips). Capture the preview with fictional data in both themes.
- [x] Verify the phone safe-area spacing and keyboard navigation in mobile Chrome and iPhone WebKit using simulated viewport changes. The full Playwright run and one targeted rerun covered 105 passing checks with 6 expected skips.
- [x] Verify the Savings account editor and last-saved timestamp on mobile Chrome, iPhone WebKit, and desktop Chrome.
- [ ] **Human:** check the header and keyboard on a physical iPhone and review the desktop and mobile layouts in both themes.

## Phase 23: Sync Indian stocks from Zerodha Kite

- [x] Worker routes `/api/kite/accounts`, `/api/kite/login` and `/api/kite/holdings` with the session check, checksum exchange and immediate logout, plus unit tests.
- [x] Stocks › Sync from Kite: account and portfolio dialog, the `/stocks/kite-callback` route with a state check, and a handoff to the shared import preview with T1 quantity.
- [x] Unit tests for the mapping, the service and the callback. Playwright spec `e2e/stocks-kite.spec.ts` and accessibility audits for the dialog and the callback error.
- [ ] **Human:** set each Kite app's redirect URL to `https://<site>/stocks/kite-callback`, add `KITE_ACCOUNTS` as a Cloudflare secret, and compare the first sync of each account with Kite's Holdings, including pledged and T1 shares.

**Acceptance:** an on-demand sync per Zerodha account previews additions, updates and missing holdings before writing, and no Kite token or secret reaches the browser bundle, logs or the database.

## Phase 24: Sync mutual funds from CAMS

- [x] 24A: migration `0042_cams_syncs.sql` (queue, preview, atomic import), `tools.cams.sync`, `cams.yml`, and tests for the job, functions and RLS.
- [x] **Human:** apply `0042`, add the `cams` environment secrets, run the dry run, then one real sync. CAMS accepted GitHub's runners.
- [x] 24B: Worker routes `/api/cams/*`, Mutual Funds › Sync from CAMS (investor, portfolio and start date), progress, and the import preview, with unit, E2E and accessibility tests.
- [x] 24C: each request chooses its runner (GitHub Actions or the owner's server; migration `0045_cams_runner.sql`), and both jobs can be active together.
- [x] 24D: the owner can request the statement by hand and the job only looks for its email (migration `0054_cams_manual_request.sql`).
- [ ] **Human:** apply `0054`, update the server's checkout, then push.
- [ ] **Human:** apply `0043`, `0044` and `0045`, add the Cloudflare `CAMS_INVESTORS` text variable, then review and import the first preview per investor.

**Acceptance:** a sync per investor previews additions and updates before writing, submits each CAMS request once, and leaves no personal data in public logs or artifacts.

## Risks and mitigations
| Risk | Mitigation |
|---|---|
| Free stock price sources are unofficial or break | `PriceProvider` interface, fallback provider, manual price override column, job-failure notification |
| Fund name to AMFI code mismatch | Strict matching, `unmatched.csv`, owner confirms |
| Supabase free project pausing | Daily jobs + weekly keep-alive |
| Data loss | Weekly encrypted backup, `docs/RUNBOOK.md` restore steps |
| Financial data in a public site | RLS on every table, sign-up disabled, optional Cloudflare Access, no data caching in service worker |
