# Data model

The tracker stores current positions, account balances, and the activity ledgers needed to reconstruct them. Mutual fund transactions come from original CAMS detailed CAS PDFs. US stock positions are reconciled from trades and dated share adjustments. Market data keeps the latest and previous stored quotes. One login owns the portfolios.

The schema inventory below reflects migrations through `0061`. [SQL migrations](../supabase/migrations) · [Generated database types](../web/src/app/core/db.types.ts)

## Ownership and access
- Owner tables use `owner_id` and row-level security. Grants and write paths vary by table. The four foreign equity tables are read-only to the signed-in client. Client writes go through owner-checked database functions.
- A **portfolio** groups one owner's rows. The owner can see all their portfolios, and the portfolio switcher scopes app totals.
- Owner RLS checks the row's `owner_id`. Single-column foreign keys such as `mf_holdings.portfolio_id → portfolios.id` check that the parent exists. Employee equity, ESPP and `foreign_holding_adjustments` also use composite keys that pair the relationship with `owner_id`. The foreign trade, wallet movement and stored holding tables reference `portfolios.id`.
- Signed-in users can set manual stock prices, USD/INR rates and NPS NAVs in the shared market tables. The jobs write mutual-fund NAVs and job run logs through the service role. [Access control](SECURITY.md#access-control)

## Owner tables
| Table | Purpose | Key columns |
|---|---|---|
| `portfolios` | People or accounts being tracked | `name` (unique), `sort_order`, `is_active`, `tax_slab` (percent, null if not set), `us_cash` (USD cash saved by Sync from INDmoney, latest only, null if not set) |
| `mf_holdings` | Mutual fund holdings | `portfolio_id`, `scheme_code` (AMFI), `scheme_name`, `folio`, `units`, `invested` |
| `mf_transactions` | Imported CAMS mutual-fund transactions | `portfolio_id`, `source_key` (stable import identity), `scheme_code`, `scheme_name`, `folio`, `transaction_date`, `transaction_type`, generated `transaction_side`, `description`, signed `amount` / `units`, `nav`, `balance`, `stamp_duty` (purchases only; `amount` excludes it) |
| `mf_xirr` | Precomputed mutual-fund XIRR (`0020`) | `scope` (`all`, `portfolio`, `position`), `portfolio_id`, `holding_id`, `xirr`, `live_xirr`, `as_of` |
| `stock_holdings` | Indian stocks, and US positions without trades (imported from INDmoney or entered before the US ledger) | `portfolio_id`, `market` (IN/US), `symbol`, `name`, `currency`, `quantity`, `avg_price`, `invested` |
| `stock_trades` | Indian stock buys and sells, kept beside the holdings (`0065`, `0066`) | `portfolio_id`, `symbol`, `entry_date`, `side` (`buy` or `sell`), `quantity` (> 0), `price` (INR, 0 only for a buy), and the broker's `instrument_id`, `trade_id`, `order_id` and `external_trade_type` (text, null unless the imported file has them; the client ID is never saved). No unique key, because two equal fills are valid |
| `foreign_wallet_movements` | US wallet deposits, withdrawals and dividend credits | `portfolio_id`, `entry_date`, `side`, `currency`, `amount` (USD), `inr_amount`, `exchange_rate`, `gst`, `tcs`, `bank_fee`, `symbol`, `name`, `gross_amount`, `tax_withheld`. See [Foreign equity](#foreign-equity) for which fields apply to each entry type. |
| `foreign_trades` | US stock buys and sells | `portfolio_id`, `market`, `symbol`, `currency`, `entry_date`, `side`, `quantity`, `price`, `amount` (gross USD), `commission` (USD), `sequence_no` |
| `foreign_holdings` | Reconciled open US positions | `portfolio_id`, `market`, `symbol`, `currency`, `quantity`, `invested` (principal plus buy commission), `buy_commission`, generated `avg_price`, `created_at`, `updated_at` |
| `foreign_holding_adjustments` | Dated share-count adjustments | `portfolio_id`, `symbol`, `effective_on`, `quantity`, `kind` (`override` after same-day trades or `opening` before them) |
| `equity_securities` | Companies | Name, market, symbol, currency and latest dated manual price for private shares. Optional Schedule FA details: `country_name`, `country_code`, `address`, `zip_code`, `entity_nature` |
| `foreign_companies` | Schedule FA details of US tickers held at a broker | `symbol`, optional `name`, `country_name`, `country_code`, `address`, `zip_code`, `entity_nature`; unique per owner and symbol. Separate from `foreign_holdings`, which loses a row once a stock is fully sold |
| `equity_grants`, `equity_schedule` | RSU and ESOP awards and dated tranches | Portfolio, company, award type, grant date and quantity, strike or grant price, optional expiry |
| `equity_events` | Actual vesting and exercise lots | Grant, optional tranche, event and allotment dates, quantity, historical FMV and FX, taxes and exercise cost. RSU vests can add the payroll perquisite and tax rate |
| `equity_sales`, `equity_sale_lots` | Sale headers and lot allocations | Portfolio and security, sale price and fees, trade FX, bank credit and cashless deductions |
| `espp_wallets` | ESPP payroll cash accounts | `portfolio_id`, `security_id`, `currency`, `mode`, `tracked_from` |
| `espp_offerings` | Dated ESPP offerings | `portfolio_id`, `wallet_id`, `label`, `starts_on`, `ends_on`, optional `first_purchase_on`, `second_purchase_on` |
| `espp_wallet_entries` | ESPP cash ledger | `portfolio_id`, `wallet_id`, `kind`, `posted_on`, `amount`, optional `offering_id` and `to_offering_id` |
| `espp_purchases` | ESPP purchases, funding and share delivery | `portfolio_id`, `offering_id`, `purchased_on`, `delivered_on`, `quantity`, `tax_units`, `tax_paid_inr`, `price`, `fees`, `currency`, funding, refunds and optional INR cost and tax basis |
| `savings_accounts` | Bank balances | `portfolio_id`, `bank`, `balance` |
| `pf_companies` | Employment details for each PF company | `portfolio_id`, `company`, `start_date`, optional `exit_date`. One row per portfolio and company. A PF entry automatically creates the row when needed (`0021`) |
| `pf_entries` | Provident fund passbook: one row per company, wage month and type | `portfolio_id`, `company`, `contribution_type` (`monthly` or `interest`), `transaction_date` (when it was credited), `wage_month` (`Jan`…`Dec`) and `wage_year` (monthly rows only; null for interest), `employee_amount`, `employer_amount`, `pension_amount` (0 for interest). One monthly row per portfolio, company, wage month and year; one interest row per portfolio, company and financial year of its transaction date (partial unique indexes, `0006`). A ledger by the owner's choice |
| `ppf_entries` | Public Provident Fund passbook: one row per deposit or yearly interest credit | `portfolio_id`, `account` (a label such as `SBI PPF`; the same name in two portfolios is two accounts), `entry_date`, `entry_type` (`investment` or `interest`), `amount` (> 0). One interest row per portfolio, account and financial year of its date (partial unique index, `0007`). Deposits above ₹1,50,000 a year are allowed and only flagged. A ledger by the owner's choice |
| `nps_holdings` | NPS Tier I: current units per account and scheme | `portfolio_id`, `account` (a label such as `My PRAN`; the same name in two portfolios is two accounts), `scheme_class` (`E`, `C`, `G`, or `A` for old accounts), `scheme_code` (NPS code such as `SM008001`, null until known), `scheme_name`, `units`, `units_as_of` (statement date). One row per portfolio, account and scheme class. Schemes are rows, not columns: each has its own code and NAV |
| `nps_contributions` | NPS contributions | `portfolio_id`, `account` (same label as `nps_holdings`), `contribution_date`, `contributor` (`self` or `employer`), `amount` (> 0). Not split by scheme. A ledger by the owner's choice |
| `nps_xirr` | Precomputed NPS XIRR (`0020`) | `scope` (`all`, `portfolio`, `account`), `portfolio_id`, `account`, `xirr`, `as_of` |
| `fixed_deposits` | Fixed deposits: one row per FD | `portfolio_id`, `bank` (1 to 60 characters), `start_date` (date of investment), `maturity_date` (after the start), `principal` (> 0), `rate` (yearly %, > 0 and < 100, up to 3 decimals), `compounding` (`monthly`, `quarterly` (default), `half_yearly`, `yearly`, or `payout` when interest is paid out). Maturity amount, value and days left are calculated, never stored (`0009`) |
| `insurance_policies` | Insurance policies: one row per policy (`0055`) | `portfolio_id`, `policy_type` (`term`, `savings`, `health`, `vehicle`, `other`), `insurer`, `plan_name`, `policy_number` (optional), `cover_amount` (required except for vehicle and other), `premium` (> 0, with GST), `premium_frequency` (`monthly`, `quarterly`, `half_yearly`, `yearly`, `one_time`), `start_date`, `next_due_date` (null when no premium is left), `last_premium_date`, `end_date`, `maturity_amount` (savings only), `nominee`, `notes`. Latest state only; premiums paid are in `insurance_payments`. Status is calculated, never stored. Not part of net worth or the snapshots |
| `insurance_payments` | Insurance premiums paid: one row per payment (`0056`) | `policy_id` (same owner; deleted with the policy), `paid_on`, `amount` (> 0, with GST), `due_date` (the premium it paid, the first one if it paid several; optional when added by hand; unique per policy). Mark paid goes through `pay_insurance_premium`, which saves the payment and moves the policy's dates together and refuses a premium that is no longer due; `undo_insurance_premium` reverses it |
| `expense_categories` | The owner's own list of categories, shared by all portfolios (`0059`) | `name` (1 to 40 characters, unique per kind ignoring case), `kind` (`expense` or `income`, fixed once created), `is_active` (a retired category keeps its entries). Cannot be deleted while entries or recurring items use it |
| `expense_budgets` | Monthly budgets: one row each time a budget changes (`0059`) | `portfolio_id`, `category_id`, `from_month` (first of month; applies until a later row), `amount` (> 0; null ends the budget). Unique per portfolio, category and month |
| `recurring_expenses` | Expenses and income that repeat every month (`0059`) | `portfolio_id`, `category_id`, `amount` (> 0), `day_of_month` (1 to 31; the last day in shorter months), `start_month`, `end_month`, `is_active`, `paid_by`, `card_id`, `note`. Whether a month was added is derived from the entries, never stored |
| `expense_entries` | Expenses and income: one row per entry (`0059`) | `portfolio_id`, `category_id` (its kind says whether this is an expense or income), `spent_on`, `amount` (> 0), `paid_by` (`upi`, `cash`, `debit`, `bank`, `card`; optional; `debit` since `0060`), `card_id` (only with `card`; cleared when the card is deleted), `note`, `recurring_id` and `recurring_month` (the item and month it was added for; unique together, so a month is never added twice). A ledger by the owner's choice. Not part of net worth or the snapshots |
| `dividends` | Standalone Dividends report | `portfolio_id`, `market` (`IN` or `US`), `symbol` (uppercase, 1 to 20 characters), `paid_on`, `amount_inr` (> 0), `amount_usd` (> 0 for US, null for India), and optional US details from INDmoney: `exchange_rate` (INR per USD), `amount_usd_after_tax`, `amount_inr_after_tax` (zero or more). Totals and Schedule FA never use the after-tax amounts. Credits can repeat on the same date. US broker wallet credits are recorded separately in `foreign_wallet_movements`. |
| `credit_cards` | The card itself | `portfolio_id`, `name`, `bank`, `bill_day`, `due_day`, `is_active` |
| `card_bills` | One row per card per month | `card_id`, `statement_month` (first of month), `due_date`, `amount` (null = not received yet), `paid_amount`, `paid_on`, `notes`; unique (card_id, statement_month) |
| `portfolio_snapshots` | Daily totals per portfolio | `portfolio_id`, `snap_date`, `mf_value`, `india_stocks_value`, `us_stocks_value`, `foreign_wallet_value`, `rsu_esop_value`, `espp_value` (delivered shares), `espp_wallet_value`, `espp_pending_value`, `savings`, `card_dues`, `pf_balance`, `ppf_balance`, `nps_value`, `fd_value`, `mf_invested`, `india_stocks_invested`, `us_stocks_invested`, `espp_invested`. New columns are 0 on older days, except the invested columns, which are null, and `us_stocks_value`, which is null on days recorded before the split; `india_stocks_value` then holds both markets. The Indian Stocks history includes those combined days; the US Stocks history skips a day if any selected portfolio has no US value. |
| `cams_syncs` | CAMS sync queue and the statement awaiting review; one latest-only row per portfolio, not a ledger and not in backups | `portfolio_id` (unique), `request_id`, `runner` (`github` or `server`, chosen per request), `method` (`automatic`: the job fills in the CAMS form, or `manual`: the owner does), `from_date`, `to_date`, `status` (`queued`, `requesting`, `waiting`, `ready`, `imported`, `failed`), `message`, `preview` (jsonb, cleared on import) |
| `kite_accounts` | Zerodha connection for Sync from Kite, at most one per portfolio (`0057`, `0058`); not in backups | `portfolio_id` (unique, deleted with the portfolio), `api_key`, `api_secret_id` (Supabase Vault). Read and delete only; `save_kite_account` writes |
| `cams_investors` | CAMS connection for Sync from CAMS and the server command, at most one per portfolio (`0057`, `0058`); not in backups | `portfolio_id` (unique, deleted with the portfolio), `email`, `gmail_email`, `confirmation_text`, and Vault ids `pan_secret_id` (null when not given), `pdf_password_secret_id`, `gmail_app_password_secret_id`. Read and delete only; `save_cams_investor` writes. Deleting a row of either table deletes its secrets |
| `us_syncs` | Latest INDmoney sync kept beside a portfolio's US trades, at most one per portfolio (`0064`); not a ledger | `portfolio_id` (unique), `cash` (USD; null if it was never read), `synced_at` |
| `us_sync_holdings` | Holdings of that sync, deleted with it | `portfolio_id`, `symbol` (unique per portfolio), `quantity` (nine decimals), `avg_price`, `invested` |
| `indmoney_accounts` | INDmoney Client ID for Sync from INDmoney, at most one per portfolio (`0061`); not in backups | `portfolio_id` (unique, deleted with the portfolio, same owner), `client_id` (visible ASCII, up to 128 characters; not a secret). The MPIN, authenticator code and access token are never stored |
| `settings` | Preferences | `key`, `value` (jsonb). Keys: `portfolio_scope` (the portfolio switcher), `stock_sync` (last Kite import) and `mf_sync` (last CAMS import), both by portfolio id (imports from before `0058` stay under their old account or investor id, and are found by `portfolioId`), with `at`, `portfolioId`, `holdings`, `deleted`; the app writes `stock_sync`, `import_cams_sync` writes `mf_sync` |

The same fund or stock can appear in multiple portfolios. Mutual-fund holding uniqueness includes `owner_id`, `portfolio_id`, `scheme_name`, `scheme_code` and `folio`. Null scheme codes and folios compare as empty strings in the index. [Migration 0025](../supabase/migrations/0025_mf_holdings_natural_scheme_code.sql)

Indian stock CSV import upserts `stock_holdings` by owner, portfolio, market and symbol. The same transaction deletes only the explicitly selected missing holding IDs from the destination portfolio. Portfolio deletion cascades to its holdings and requires UI confirmation. [Migration 0026](../supabase/migrations/0026_import_indian_stocks.sql)

Sync from INDmoney saves US holdings the same way through `import_us_holdings`, which refuses a portfolio with US trades. `stock_holdings.quantity` keeps nine decimals for fractional US shares. [Migration 0062](../supabase/migrations/0062_import_us_holdings.sql)

For a portfolio with US trades, `save_us_sync` replaces its `us_syncs` row and holdings in one transaction. It refuses an empty list or a list with an unusable row, null cash keeps the amount saved before, and trades and wallet entries are never touched. [Migration 0064](../supabase/migrations/0064_us_syncs.sql)

`import_us_holdings` also stores INDmoney's trading cash in `portfolios.us_cash`; null leaves it unchanged. While it is set, `v_foreign_wallet_balances` returns it instead of the sum of wallet entries and trades, so Stocks, Overview and snapshots all use it (unless a saved sync has its own cash). A trigger clears it when the owner changes `foreign_wallet_movements` or `foreign_trades`. Restores use the service role, which the trigger ignores. [Migration 0063](../supabase/migrations/0063_us_cash_balance.sql)

Migration `0036` adds nullable `tax_units` (null for salary deduction, positive for sell to cover) and `tax_paid_inr` (null when unknown) to ESPP purchases. Migration `0037` allocates the full purchase cost across net shares (gross quantity less tax units). Before delivery the full cost is pending. After delivery, ordinary sales and remaining holdings each use their share of that cost at the same rate per net share. If tax consumes all units, there is no per-share cost, pending value or held basis. The separately reported tax basis still uses gross quantity. Wallet debits and payroll gains remain gross. Automatic tax sales create no sale proceeds or realized gain entries. The snapshot job reads `pending_cost_inr` from the lot view. Historical snapshots are unchanged.

ESPP wallets are scoped by company and portfolio. Offerings have editable dates and share a wallet. Wallet entries record payroll deductions, opening balances, refunds, transfers and corrections. A purchase supplies a dated wallet debit and can supply a separate dated refund. Purchases retain delivery, payroll-reported gain, payroll valuation inputs and any separately reported tax basis.

## Latest-only market data (shared, no personal data)
| Table | Key | Columns |
|---|---|---|
| `mf_nav_latest` | `scheme_code` | `nav`, `nav_date`, `prev_nav`, `prev_nav_date`, `category` (AMFI's scheme category, null until the NAV job has seen the fund) |
| `stock_price_latest` | `(market, symbol)` | `close`, `price_date`, `prev_close`, `prev_price_date`, `source`, `is_manual` |
| `nps_nav_latest` | `scheme_code` (e.g. `SM008001`) | `nav`, `nav_date`, `prev_nav`, `prev_nav_date`, `is_manual` |
| `fx_latest` | `pair` (e.g. `USDINR`) | `rate`, `rate_date`, `prev_rate`, `prev_rate_date`, `is_manual` |
| `job_runs` | id | `job`, `status`, `message`, `started_at`, `finished_at` |
| `job_triggers` | `job` (`fetch_nav`, `fetch_prices`, `fetch_fa_data`) | `triggered_at`, `triggered_by`: the last Run now from the website. One row per job, claimed through `claim_job_trigger` (30-minute lock, [Architecture](ARCHITECTURE.md)) |

Quote tables keep one row per scheme, stock or currency pair. `job_runs` retains individual runs for 72 hours from `started_at` (pruned after each recorded run), and `job_triggers` keeps the latest claim per job.

**How "today's change" works without history:** jobs call SQL functions `upsert_mf_nav`, `upsert_nps_nav`, `upsert_stock_price` and `upsert_fx_rate`. When the incoming date is newer than the stored one, the stored value moves into `prev_*` and the new value replaces it. If the date is the same, the value is corrected in place. If the date is older, it is ignored. Day change = `units * (nav - prev_nav)`.

Limitations to accept: a brand-new fund shows 0 day change until its second NAV date arrives; if jobs miss several days, "previous" is the last value the job saw. A stock, FX or NPS NAV row with `is_manual = true` is never overwritten by jobs (manual override from Settings). Deleting the manual row hands the symbol back to the jobs on their next run.

For US stocks, Yahoo quotes use the sources `yahoo`, `yahoo-pre-market`, `yahoo-after-hours` or `yahoo-overnight`. The quote date uses New York time. `prev_close` is the last stored price for the preceding stored date and can include an extended-hours trade. [US price sources](ARCHITECTURE.md#jobs)

## Past prices for Schedule FA
The one exception to latest-only market data. Both tables cover US tickers held, from the first purchase to the last finished trading day, and can be fetched again, so backups leave them out. Signed-in users can only read them.

| Table | Key | Columns |
|---|---|---|
| `fa_prices` | `(symbol, year)` | `closes` (date → close as traded that day, USD), `splits` (every split known, used to restate old share counts), `name` and `instrument_type` from Yahoo |
| `fa_rates` | `year` | `rates` (date → INR per USD), `source`: `sbi` (telegraphic transfer buying rate) or `reference` (Frankfurter, for years before the SBI archive begins) |

## Job messages
On success `job_runs.message` is a JSON summary; on failure it is plain text (the error). Settings › Job runs shows both in words.
- `fetch_nav`: `{"updated": 42, "unmatched": ["123456", ...], "nav_date": "2026-11-03"}`. `unmatched` lists scheme codes from `mf_holdings` that were not in the AMFI file; Settings › Data check shows those funds as "not found in the AMFI file".
- `fetch_nps_nav`: `{"updated": 3, "unmatched": ["SM000000"], "nav_date": "2026-11-06", "source": "npstrust" | "protean"}`. `unmatched` lists codes from `nps_holdings` not in the file; Settings › Data check shows those schemes as "not found".
- `compute_xirr`: `{"mf_rows": 12, "nps_rows": 4, "as_of": "2026-11-29"}`. Count of precomputed rows written to `mf_xirr` and `nps_xirr`.
- `fetch_prices`: `{"updated": 5, "missing": ["US:SYMBOL"], "sources": {"nse": 3, "yahoo": 2}, "fx": "frankfurter" | "yahoo" | "manual" | "not needed"}`. A missing symbol keeps its last price (the stale badge shows its age); the job fails only when nothing could be priced or USD/INR is needed and unavailable.
- `fetch_fa_data`: `{"tickers": 4, "missing": 1, "years": 6, "estimated_years": 0}`. Counts only; the page names what is missing.
- `snapshot`: `{"rows": 2, "snap_date": "2026-11-04"}`; `backup`: `{"file": "backup-2026-11-08.json.age", "rows": {table: count}}`; `keepalive`: `{"ok": true}`.

## Views (security_invoker = true)
- `v_mf_holdings`: holdings + latest NAV, `prev_nav`, `current_value`, `pl`, `day_change`.
- `v_stock_holdings` joins `stock_holdings` to the latest and previous quotes and computes current value, P&L and day change in the holding's currency.
- `v_stock_positions`: combines `stock_holdings` and reconciled `foreign_holdings`. It exposes `buy_commission` for reconciled positions and null for legacy and Indian holdings.
- `v_net_worth_positions`: what counts towards totals. It is `v_stock_positions` plus `synced`, except that a portfolio with a row in `us_syncs` takes its US positions from `us_sync_holdings` only. Overview, snapshots and the data check read it; the US ledger's previews and the From trades view read `v_stock_positions`.
- `v_net_worth_wallets`: the same for USD cash: `us_syncs.cash` when it is known, otherwise `v_foreign_wallet_balances`.
- `v_foreign_wallet_balances`: derives the USD `balance` per owner, portfolio and settlement currency from wallet and trade activity.
- `v_equity_lots` values acquired shares. `v_equity_sale_details` calculates proceeds and P&L per lot. `v_equity_portfolio_values` rolls the shared lot valuation up for snapshots.
- `v_espp_lots` values delivered ESPP lots and exposes pending cost. Before delivery, held units are zero. After delivery, held units equal gross quantity less tax units and ordinary sales. `v_espp_wallet_activity` combines wallet entries with purchase funding and refunds. `v_espp_wallet_values` exposes each wallet's cash balance and INR value.
- `v_card_bills`: bills + `card_name`, `portfolio_id`, `balance` and derived `status`.

## Credit card bills (monthly)
- A `credit_cards` row describes the card (bill day, due day). Each month gets one `card_bills` row.
- **Creating a month:** a "Create this month's bills" action adds a row for every active card with `amount = null` ("awaiting statement") and `due_date` computed from the card's days. You enter the amount when the statement arrives.
- **Due date rule:** statement month M. If `due_day > bill_day`, due date is in month M on `due_day`; otherwise it is in month M+1. If the month is shorter than `due_day`, use the last day of that month.
- **Status (derived in `v_card_bills`, never stored):**
  - `awaiting`: amount is null
  - `paid`: `paid_amount >= amount`
  - `overdue`: not paid and `due_date < today`
  - `partial`: some paid, not overdue
  - `unpaid`: nothing paid, not overdue
- **Mark paid:** sets `paid_amount = amount` and `paid_on = today` (editable). A partial payment is just a smaller `paid_amount`.
- **Balance** = `max(amount - paid_amount, 0)`. Net worth deducts the remaining balances of all billed statements in scope once, regardless of the month selected on Credit cards.
- **Next due** = the unpaid bill (balance > 0) with the earliest `due_date`. Urgent if it is due within 3 days or overdue; labelled "Overdue" once the date has passed.
- **Earlier months:** the Cards page lists bills from months before the selected one that are not paid, including ones whose amount was never entered.
- **Cards without a bill day or due day** are skipped by "Create this month's bills" (their due date cannot be computed) and are listed by Settings › Data check.

## SIP and redemption reporting
SIP & Redemptions groups imported `mf_transactions` by transaction date (April to March for Indian financial years), active portfolio and scheme within folio. It includes transactions for closed holdings. SIP invested sums the absolute INR amounts of both `PURCHASE_SIP` and `PURCHASE`, including any lump-sum purchases recorded in the ledger. Redeemed and Switched out sum `REDEMPTION` and `SWITCH_OUT` separately. Dividends and merger transfers are outside those totals. Missing amounts are omitted and flagged. A reversal cancels either purchase type when it matches exactly one purchase on the same date in the same portfolio, scheme and folio, with matching amount, units, NAV and running balance. Ambiguous and unmatched reversals are flagged.

Realized P&L is reported separately for redemptions and switch-outs. For each portfolio, scheme and folio, the calculation replays the entire imported history before filtering the report period. FIFO matches units sold against earlier purchases, SIP purchases, switch-ins and dividend reinvestments at their recorded acquisition amounts. Running balances determine same-day order when it can be resolved. Confirmed reversed purchases are excluded. P&L is recorded proceeds less the matched cost of the units sold. Purchase cost includes stamp duty; proceeds are the CAS amounts before separate fee or tax adjustments. If any exit in a rollup has incomplete cost or transaction history, that exit type’s P&L and matched cost are unavailable for the rollup while its recorded proceeds remain visible.

### Long-term and short-term units
A fund's dialog splits the units held now by how long they have been held (`core/calc/mf-holding-term.ts`). It uses the same FIFO replay as realized P&L, so sales come out of the oldest purchases. P&L for each term is its units × latest NAV less their purchase cost. It ignores exit loads.

Units are long term when held for **more than** the limit: units bought on 1 January 2025 with a 12-month limit are long term from 2 January 2026. The limit follows `mf_nav_latest.category`:

| Fund type | AMFI category | Long term after |
|---|---|---|
| Equity | Equity schemes, ELSS, aggressive hybrid, arbitrage, equity savings, equity index funds and ETFs | 12 months |
| Listed, not equity | Gold, silver and overseas ETFs | 12 months |
| Other | Overseas funds of funds, balanced hybrid, overseas funds under an equity heading | 24 months |
| Debt | Debt and income schemes, debt index funds, conservative hybrid | Bought from 1 April 2023: never. Earlier: 24 months |
| Debt ETF | Debt ETFs | Bought from 1 April 2023: never. Earlier: 12 months |
| Unclear | Domestic funds of funds, balanced advantage, multi asset, retirement, children's and life cycle funds, other ETFs, any other heading | Short term up to 12 months. Bought before 1 April 2023: 24 months. Other units are not split |

- AMFI lists equity, debt and overseas index funds under the same headings ("Other Scheme - Index Funds", "Index Funds - Equity Funds"), so those funds are classified by name. A fund that combines equity with G-Secs, or holds REITs, is unclear.
- Purchases, SIPs, switch-ins and reinvested dividends start a holding period. Units from mergers, segregation or gifts, and units held before the imported history starts, have no known purchase date and are not split.
- If the history leaves more units than the holding, nothing is split.
- **Estimated tax** (`mfTermTax`) is the tax on each term's gain if the units were sold today, at the 2026-27 rates: 12.5% on long-term gains of every fund type and 20% on short-term gains of equity funds. Short-term gains of other funds are taxed at the income slab rate: the portfolio's `portfolios.tax_slab`, or “Slab rate” instead of an amount when it is not set. It is not estimated when the fund's type is unclear. A loss has no tax and is not set off against another gain.
- The estimate leaves out cess, surcharge and the ₹1.25 lakh yearly exemption, which covers all equity gains together and not one fund. It uses the purchase cost, so tax may be lower on equity units bought by 31 January 2018. The dialog says so where it applies.
- Basis: Income-tax Act 2025, section 76 (debt funds), and the holding periods and rates in [ICICI Prudential's 2026-27 tax summary](https://www.icicipruamc.com/blob/knowledgecentre/tax_reckoner/Tax%20Reckoner%202026-27.pdf). Review the table when the law changes.

### Category allocation

Mutual funds › Allocation groups open funds with a NAV by `mf_nav_latest.category`, so the groups add up to Current value. A group is split into categories, and every share is of that total. A fund held in several folios or portfolios counts once.

| Group | Contents |
|---|---|
| Equity | Equity schemes, ELSS, "Growth", Indian equity index funds and ETFs |
| Debt | Debt, income and gilt schemes, infrastructure debt funds, debt and liquid index funds and ETFs |
| Hybrid | Aggressive, balanced and conservative hybrid, balanced advantage, multi asset, arbitrage, equity savings, hybrid index funds and ETFs |
| Gold & silver | Gold and silver ETFs, and domestic funds of funds with gold or silver in the name |
| Overseas | Overseas funds of funds, ETFs and index funds, and overseas funds AMFI lists as equity |
| Other | Other funds of funds, retirement, children's and life cycle funds, and any heading not listed here |
| Not classified | No category saved |

- AMFI's old and new wordings of a category share one label (`mfCategory` in `core/calc/mf-category.ts`). Low Duration and Ultra Short to Short Term stay separate because AMFI does not say they are the same.
- AMFI's mixed index fund and ETF headings are settled by scheme name. A name that does not settle it goes to Other.
- The groups follow AMFI's category, not the tax type above: arbitrage funds are Hybrid here but taxed as equity. They describe the fund, not what it holds: a multi asset fund is wholly Hybrid.

## Calculations (single source of truth)
Let `nav` be the latest NAV and `prev_nav` the previous stored NAV (equal to `nav` if none).
- MF current value = `units * nav`; P&L = `current_value - invested`; P&L % = `P&L / invested * 100` (0 if invested is 0); day change = `units * (nav - prev_nav)`.
- Stock current value = `quantity * last_close` (stock's currency); P&L and day change as above.
- Current USD market values convert to INR using `fx_latest` for `USDINR`. The US Holdings toggle uses a separate funding rate for invested cost. See [Foreign equity](#foreign-equity).
- **Employee equity.** Record actual vesting independently of scheduled tranches. Allotted shares held equal acquired quantity less shares withheld or automatically sold for taxes and recorded sale quantities. Options are consumed on the exercise date. A pending allotment has no held shares. Use the current market quote or latest dated private value and USD/INR for valuation.
- **RSU payroll figures.** An RSU vest can store `perquisite_inr` (payroll's INR value of all shares before tax) and `tax_rate` (percent). When the perquisite is present, the `equity_payroll_values` trigger sets `fx = perquisite_inr ÷ (quantity × fmv)` for USD vests, and `vestPayroll` previews it in the form. `tax_units` and `tax_paid_inr` are the owner's figures. The form suggests `quantity × tax_rate ÷ 100` shares and shows `tax_units × fmv × fx` next to the tax for comparison only. Without a perquisite, `fx` is entered by hand.
- **Basis and returns.** Historical INR basis per share equals the vesting or exercise FMV multiplied by the entered acquisition FX. Unrealized P&L is current value less held basis. ESOP purchase cost is quantity times exercise price. Perquisite is the positive difference between FMV and exercise price times quantity. Acquisition expenses include purchase cost, fees and recorded INR tax. Return divides P&L by the corresponding FMV basis and is blank for zero basis.
- **ESPP.** End-of-day balance cannot go negative in the pool or an individual offering with separate tracking. Share lots are valued after delivery. Investment gain uses documented cash cost. The separately reported tax basis is used only for the gain calculated from that basis. Daily snapshots store delivered shares, wallet value and pending purchase cost separately. Migration `0022` preserves older combined equity values as RSU/ESOP because latest-only market prices cannot reconstruct the historical split; ESPP share history starts with the first new snapshot.
- **Sale reconciliation.** Allocate fees by quantity and bank credit by post-deduction payout. Before credit use net proceeds multiplied by trade FX. After credit use the INR credit plus cashless deductions converted at the effective bank rate. This rate is actual INR credit divided by the post-deduction foreign payout. If the foreign payout is zero, use trade FX for deductions. INR trades use a rate of 1. Subtract allocated FMV basis for realized P&L. The tax total uses the lot's reported INR amount when entered and otherwise counts recorded cashless tax deductions at the effective or trade rate. Holding-period classification for ordinary equity sales from 23 July 2024 uses the allotment date and the applicable 12- or 24-month calendar threshold. The exact threshold is short-term. [Income Tax Department](https://www.incometaxindia.gov.in/w/capital-gain) · [Income-tax Act, 2025, section 2](https://egazette.gov.in/WriteReadData/2025/265620.pdf?v=20261118203520)
- **PF** (`core/calc/pf.ts`, and `pf_balance` in `scripts/lib/calc.py`): balance = employee + employer amounts of every row (monthly contributions and interest). Pension (EPS) = sum of `pension_amount`, shown on its own and **not** part of the balance (it is not withdrawable like PF). Employee and employer totals count monthly rows; Interest = employee + employer of interest rows. Financial years run April to March and are taken from the transaction date (as in the EPFO passbook), for the interest rule and the passbook filter. "Add wage" = the wage month after a company's latest one, credited one month after that row's transaction date, with the same amounts, except that pension held at the old EPS maximum follows the [wage ceiling raised on 17 September 2026](https://www.pib.gov.in/PressReleasePage.aspx?PRID=2313829) from ₹15,000 to ₹25,000: EPS becomes 8.33% of wages up to ₹25,000 (at most ₹2,083, was ₹1,250) and the employer's PF share falls by the same amount. Wages are taken as (employer + pension) ÷ 12%. September 2026 is split 16/14 days between the two ceilings. Pension below ₹1,250, or above the new figure, is copied as is, and so is a row with PF paid on ₹15,000 only, because actual wages are unknown. Saved rows never change, and every prefilled amount can be edited to match the passbook; a company without entries starts at last month's wages credited today. Company employment metadata is independent of entries; setting `exit_date` prevents new wage and interest entries in the UI without deleting passbook history.
- **PPF** (`core/calc/ppf.ts` and `ppf_balance` in `scripts/lib/calc.py`) adds investments and credited interest. The financial year runs from April through March, based on `entry_date`. Each yearly row shows investment, interest and the cumulative closing balance. Years without entries between the first and last recorded years carry the previous balance forward.
  - For one account, `roomLeft` is ₹1,50,000 less the year's deposits, floored at zero. The summary shows **limit reached** at zero and omits the remaining allowance. Across multiple accounts, `roomLeft` is null and the summary shows the account count.
  - The yearly report flags **Over ₹1.5 lakh** for deposits above ₹1,50,000 per account and **Below ₹500** for completed years below ₹500 from the account's first year onward. These warnings allow the entry to be saved. Interest does not count towards either threshold.
- **NPS** (`core/calc/nps.ts`, and `nps_value` in `scripts/lib/calc.py`): value = Σ `units` × the latest NPS NAV over schemes with a NAV (a scheme without one is left out and counted as unpriced); day change = units × (NAV − previous NAV). Invested = self + employer contributions; P&L = value − invested. Contributions are not split by scheme, so invested, P&L and XIRR are per account (or over several accounts), never per scheme. Scheme mix = each class's share of value. Per financial year (April to March, of `contribution_date`): self, employer, total and the running total contributed, from the first year with a contribution to the last (empty years at 0). An account whose latest contribution is newer than its `units_as_of` is flagged ("Units older than last contribution"): value and XIRR read low until the units are updated.
- **Mutual-fund XIRR** (`scripts/jobs/compute_xirr.py`, stored in `mf_xirr`):
  - Purchases and SIPs are negative cash flows; redemptions and dividend payouts are positive. A `REVERSAL` follows its own sign: a failed purchase (negative) returns its money, and an undone payout (positive) takes it back.
  - Overall XIRR includes closed positions and treats switches as internal. Live XIRR uses only open imported positions and treats switch-ins as investments and switch-outs as proceeds.
  - Purchases count the amount paid, `amount + stamp_duty` (`mfPaid`; `scripts/lib/mf_cost.py` and `compute_xirr` do the same), here and in every cost, P&L and invested total. `amount` stays as CAMS prints it because imports recognise saved rows by it.
  - STT and miscellaneous rows are omitted from new imports, and a stamp duty line is saved on its purchase instead of as a row. The ledger generates `transaction_side` from the CAS type. Purchase, SIP purchase and switch-in are Buy. Redemption and switch-out are Sell. Other retained types have no side.
  - Both portfolio returns use today’s value for open positions with imported transactions. A manual-only fund in that same folio contributes no terminal value.
  - Folio XIRR is calculated per scheme within a folio using only that position’s transactions and current value, including switch-ins and switch-outs. Unpriced positions make the relevant XIRR unavailable, and tracked positions with zero units have zero terminal value.
- **Fixed deposits** (`core/calc/fd.ts`, and `fd_value` in `scripts/lib/calc.py`): with `n` compounding periods a year (monthly 12, quarterly 4, half-yearly 2, yearly 1) and `t` = days / 365, amount = principal × (1 + rate / 100 / n)^(n × t). Maturity amount uses the whole term (start to maturity); value today uses the days from the start to today, capped at the term (the principal before the start, the maturity amount once matured). A `payout` FD pays interest out, so its maturity amount and value are the principal. Days left = maturity date − today (never below 0); progress = days gone by / term. "Matures soon" within 30 days; matured on or after the maturity date. Matured FDs keep counting at their maturity amount until the owner deletes them. Banks round per quarter, so their figure can differ by a few rupees.
- **Insurance policies** (`core/calc/insurance.ts`, app only): not counted in net worth, allocation or the daily snapshot.
  - Status: **Overdue** (premium date passed), **Due soon** (within 30 days), **Active**, **Ends soon** (nothing left to pay, cover ends within 30 days), **Paid up** (nothing left to pay) or **Ended**. The end date itself is still covered. A missed renewal of a health, vehicle or other policy stays Overdue, but its cover leaves the totals once the end date has passed.
  - Mark paid moves the due date by one period from the due date, not from the day it was paid. Term and savings policies stop at the last premium date or the end date, which clears the due date. Health, vehicle and other policies renew, so their end date moves by the same period. A date shortened by a small month returns to the start date's day when the month allows it.
  - Payments: total paid is the sum of a policy's `insurance_payments`; the financial year (April to March) goes by `paid_on`. A past premium counts as not recorded when no payment covers it; a payment covers the nearest premium date, within half a month of its `due_date`, or within half a period of `paid_on` when that is empty, so the last monthly premium does not pass for the first yearly one. Past premiums can be listed for a period at another frequency than the policy has now; nothing about that period is stored except its payments (`core/calc/insurance-payments.ts`).
  - Life cover = term and savings policies still covered; health cover = health policies still covered. Premiums a year = premium × payments a year over policies with a premium left to pay; one-time premiums add nothing.
- **Expenses** (`core/calc/expenses.ts`, app only): not counted in net worth, Overview or the daily snapshot. Months and years are calendar ones.
  - Spent and income add the entries whose category is of that kind. Saved = income − spent; savings rate = saved / income, and has no value without income.
  - A month's budget is the latest `expense_budgets` row up to that month. With several portfolios in scope their budgets are added. Budget left compares only categories that have a budget with what was spent in them.
  - A recurring item is due once its date in the month has come and no entry carries that item and month. Nothing is added by itself.
  - Average month divides the year's spending by the months that have entries.
- **Stock trades** (`core/calc/stock-trades.ts`, app only): trades of Indian stocks never change holdings, net worth or snapshots. They give an XIRR, worked out in the browser.
  - Buys are money out, sells are money in, and today's value of the shares held is the last inflow. Charges, taxes and dividends are not included.
  - Trades in one portfolio with the same `instrument_id` are one stock, even if its symbol changed. It goes by the symbol in the holdings, else the one traded last. If two of those symbols are held at once, they stay separate. Saved trades keep their own symbol.
  - A stock has an XIRR only when buys less sells equal the shares held in that portfolio (within 0.0001) and, while shares are held, it has a price. Otherwise it shows "—", with a warning when the shares differ.
  - The summary XIRR covers every stock that qualifies, fully sold ones included, and says how many are left out, with the name and reason of each.
- **Dividends** (`core/calc/dividends.ts`, app only): totals add `amount_inr`, the rupees received (before US tax for US stocks); `amount_usd` is shown beside US totals but never converted at today's rate (the rate on the payment day is what the bank used). Rows count for the financial year (April to March) of `paid_on`. Per financial year: India, US (₹ and $), total and number of dividends, only years with a dividend, newest first. Per stock for one year: market and symbol (the same ticker in two markets is two stocks), ₹, $ for US, count, largest first. Stat cards: this FY, last FY, all time.
- **Schedule FA** (`core/calc/schedule-fa.ts`, app only): Table A3 for one calendar year and one portfolio, one row per lot held on any day of the year.
  - Rupees = USD × the buying rate for that date, or the last one before it, rounded to whole rupees.
  - Initial value is the acquisition cost of the units held when the year began, or when acquired if later. RSU and ESOP shares use their FMV; ESPP uses the payroll FMV, else the estimated FMV from the payroll figures. Shares withheld or sold for tax are left out.
  - The running year is reported up to today. Shares still held have no closing balance until it ends. A finished year needs prices fetched after it ended (`updated_at`); older ones leave the closing balance blank and add an issue.
  - Peak is the highest daily (units × close) in USD, converted at that day's rate. Closing is the 31 December value, 0 when sold.
  - Broker sales take the oldest lots first and dated share adjustments apply. Employee sales use their recorded lots. Proceeds are before fees.
  - Dividends come only from US rows of `dividends` (`amount_usd`), never from `foreign_wallet_movements`, by the owner's choice. Each is split by units over all lots of the ticker held on `paid_on`.
  - An unknown input leaves the cell empty and adds an issue. A total with an unknown part is unknown too.
- **XIRR** (`scripts/lib/xirr.py`, `scripts/jobs/compute_xirr.py`, `core/calc/xirr.ts`): the yearly rate r with Σ amount / (1 + r)^(days since the first flow / 365) = 0 (Actual/365, as Excel's `XIRR`). NPS uses dated contributions and current value; mutual funds use the external transaction cash flows described above and current value. Solved by Newton's method with a bisection fallback between −99% and +1000% a year; shown as "—" when there is no answer or the relevant positions are unpriced. Precomputed after each NAV refresh in `nav.yml` (`compute_xirr`) and stored in `mf_xirr` and `nps_xirr` (`all`, `portfolio`, and `position`/`account` scopes) so the app reads stored returns instead of solving at runtime. Snapshots store value, not XIRR.
- Savings total = sum of balances. An account's share (the share bar) = its balance / the sum of positive balances, so an overdrawn account shows 0% and never pushes others past 100%.
- **Invested in snapshots** (`scripts/lib/calc.py`) covers the holdings the value covers, so value − invested is the P&L. US cost includes buy commission and uses the portfolio's wallet funding rate, or the latest USD/INR rate without one. ESPP is the cost of valued shares still held plus pending purchases, and null when a valued lot has no known cost. The chart leaves a gap on a day when any selected portfolio has no recorded cost. NPS has no invested column: the chart adds up the `nps_contributions` dated on or before each day, for the portfolios with an NPS value that day (`withNpsInvested` in `features/overview/overview-calc.ts`). `tools.backfill_mf_invested` fills `mf_invested` on older days from `mf_transactions` (`scripts/lib/mf_cost.py`, the same FIFO rules as realized P&L).
- **Missing prices.** A holding without a quote has no market value, P&L or day change. The same applies to the INR valuation of a USD holding with no USD/INR quote. Totals for priced stock and fund positions exclude the unpriced holdings and their costs. In US Holdings, P&L deducts both invested principal and buy commission. Employee equity continues to show share and option quantities for unpriced lots.
- **Day change in INR** for USD holdings = USD day change * today's USDINR rate; the exchange-rate move itself is not counted.
- **Portfolio scope:** every total is computed for the selected portfolio, or for all active portfolios when "All" is selected. **The default is All (family total).**

### Overview calculations

- **Net worth** sums signed values for mutual funds, stocks, the US stock wallet, held RSU/ESOP shares, delivered ESPP, pending ESPP cost, the ESPP wallet, savings, PF, PPF, NPS and fixed deposits, then subtracts card dues. Unavailable values contribute nothing. History uses the equivalent stored fields for each selected portfolio and date. Indian Stocks and US Stocks have their own history, and All Stocks adds them. ESPP history combines delivered and pending purchases, with wallet cash separate.
- **Daily change** sums mutual funds, Indian and US stocks, NPS and comparable employee shares. The investment comparison by portfolio uses the same price changes except NPS. For each employee lot use `held_units × (close − prev_close) × current_fx`, with FX equal to 1 for INR. Held units already reflect sales and withholding. Skip zero units, missing FX, missing previous prices, private valuations and mismatches between lot and quote prices. A matching unchanged price contributes zero. A category with no comparable lots has no daily figure in the breakdown.
- **Balance change** equals the last snapshot minus the first in the selected range. Show `100 × change / first` only for a positive starting value. Retain zero and negative net worth. The 1M, 3M, 6M and 1Y cutoffs are 31, 92, 183 and 366 days before today. All has no cutoff.
- **Allocation** divides each positive asset row by the sum of all positive asset rows. Zero, negative and unavailable balances have zero weight. Group totals use the same denominator even when filtered. See [Overview](UI_SPEC.md#overview) for membership.

## Rules
- Money and units use `numeric`, never float.
- A NAV or price is stale when its date is older than 4 days; the UI shows a badge.
- Holdings are hard-deleted (the weekly backup is the safety net); the UI asks for confirmation.
- The importer upserts transactions by `(owner_id, source_key)`. The source key is a SHA-256 hash of the normalized folio, scheme identifier, date, CAS type, description, amount, units, NAV, balance and occurrence index. The importer trims descriptions and collapses runs of whitespace for matching and hashing while storing the original text. It reserves exact key matches first, then reuses older keys once per matching entry in the statement date range. This does not remove existing duplicates. The occurrence index distinguishes otherwise identical entries. The key is independent of portfolio assignment, so re-imports match the same transaction even if a different destination is selected. The importer rejects an attempt to reassign a transaction to a different portfolio. The CAS closing units and reported cost replace manual units/invested only for matching fund/folio positions present in that statement. A tracked closing position has its redemption history saved and its units and cost set to zero. Manual edits never alter imported transactions; the next matching import replaces the manual holding values.
- `portfolio_snapshots` stores one valuation row per portfolio per day. Activity history lives in the individual ledgers.

## Foreign equity

### Wallet and trade ledgers

The current schema uses INR funding, the US market and USD settlement. PostgreSQL `numeric` preserves statement precision.

| Wallet entry | Required amounts | Optional fields |
|---|---|---|
| `deposit` or `withdrawal` | Positive USD `amount`, recorded `inr_amount`, positive `exchange_rate` (INR per USD) | `gst`, indicative `tcs`, `bank_fee`, all in INR |
| `dividend` | `symbol`, `gross_amount`, `tax_withheld`, `amount` (reported net USD). Dollar amounts may be zero. | `name`, positive credit-date `exchange_rate` (INR per USD) |

All wallet rows store `entry_date`. INDmoney dividend rows store the USD amount after tax as `amount`, the tax as `tax_withheld`, the rate, and no `name`. The report's "after Tax" columns hold the tax itself; `afterTaxHoldsTax` (`shared/format/indmoney-dividends.ts`) decides that over the whole file. The dividend rate is editable and is excluded from duplicate matching. Statement imports match occurrences individually, so reimporting a statement skips existing rows while preserving the option to add another matching occurrence. Broker, bank and trade status are ignored during import. Trade rows store gross USD amount independently of USD commission. Same-day trade ordering uses `sequence_no`, unique within the portfolio. [Dividends migration](../supabase/migrations/0031_foreign_wallet_dividends.sql) · [Editable-rate migration](../supabase/migrations/0032_foreign_dividend_exchange_rates.sql)

### Stored positions and adjustments

`foreign_holdings` keeps one open row per portfolio, market and symbol. Reconciliation removes a position when its remaining quantity reaches zero. FIFO consumes lots by trade date and sequence. The remaining fraction of each buy carries its share of gross cost and buy commission. In the stored row, `invested` is the combined cost, `buy_commission` is the tracked fee portion, and generated `avg_price` is `invested / quantity`. The Holdings UI displays principal as `invested − buy_commission` and uses the combined cost for P&L. [Stored holdings migration](../supabase/migrations/0028_store_foreign_holdings.sql) · [Commission migration](../supabase/migrations/0033_foreign_holding_commission.sql)

`foreign_holding_adjustments` stores one positive absolute share count per portfolio, symbol, effective date and kind. A manual `override` applies after trades on its effective date. An `opening` adjustment preserves the ordering of a converted historical split and applies before trades on that date. Adjustments scale the remaining lots proportionally and preserve their principal and buy commission. Migration `0035` removed `shares_before`, `shares_after` and `invested` from this table. It rebuilds historical manual costs from trades and stops if a saved adjustment requires open lots that are missing from the ledger. [Current adjustment migration](../supabase/migrations/0035_simplify_foreign_holding_adjustments.sql)

The authenticated client calls `write_foreign_ledger` for wallet movements, trades and import previews. It calls `write_foreign_holding_adjustment` for share-count edits. Both check ownership and lock the active portfolio. An accepted trade or adjustment write runs reconciliation in the same transaction. Backups include wallet movements, trades and adjustments. Restore normalizes older adjustments and rebuilds `foreign_holdings` from trades and the resulting share counts. [Backup and restore](RUNBOOK.md#restore-a-backup)

### Wallet totals and exchange rates

| Figure | Calculation |
|---|---|
| Total loaded | Add deposit rows' original `inr_amount` for INR or original `amount` for USD. |
| Net movements | Add deposits and subtract withdrawals using the recorded INR and USD amounts. Sum each reported INR charge separately. |
| Dividend totals | Sum gross, withheld and net USD separately. |
| Wallet balance | `v_foreign_wallet_balances` adds deposits, net dividend credits and sell proceeds, and subtracts withdrawals, gross buys and all trade commissions. |
| INR wallet balance | Multiply the available USD balance by the latest stored `fx_latest` rate for `USDINR`. Overview shows US Stock Wallet as a separate line. Snapshots store it in `portfolio_snapshots.foreign_wallet_value`. |
| INR invested cost in US Holdings | For each portfolio, weight recorded deposit and dividend rates by the USD credited. Use that rate for principal, buy commission and average price. Credits without a rate are excluded from the average. Portfolios without a recorded funding rate use the latest USD/INR rate and show an estimate notice. Current market value uses the latest rate, and P&L subtracts the combined INR cost. |
