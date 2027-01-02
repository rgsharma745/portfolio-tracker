# Loading your data (owner guide)

How to add, import and read your data. Most entries are quickest in the app; CSV or SQL suits many rows at once ([Loading with CSV or SQL](#loading-with-csv-or-sql)).

## Adding entries

On first sign-in the app asks you to create your first portfolio (more in Settings › Portfolios). After that, open **⋯** in a page's toolbar for its Add, Record, Import and Export commands. Empty lists show their first-entry button directly, and individual records keep their own controls. Rows created in the app get the right `owner_id` automatically.

Choose the portfolio when you add an entry. You can edit its other details later, but the portfolio stays fixed. Changing the portfolio in the page header only changes which entries you see.

For Indian stocks, enter either the amount invested or the average price; the app works out the other from the quantity. Export CSV on the holdings lists saves the visible rows.

To try things out first, run a throwaway copy of the app and database on your machine: `cd web && npm run db:start && npm run start:local` (see [AGENTS.md](../AGENTS.md#commands-keep-this-list-current)).

## Reading Overview

Choose **All portfolios** for the family total or select one portfolio in the header. Use **Hide amounts** to mask rupee values. Percentages, names and chart shapes remain visible.

| Question | Where to look |
|---|---|
| What is my current balance? | **Net worth** includes savings, wallets and retirement balances and deducts unpaid bills across all months once. Open [Credit cards](#credit-card-bills) to review dues. |
| What drove the latest price move? | **Daily contributors** opens on **Asset types**. Switch to **Holdings** for the five largest moves by rupee impact. Use **Show all holdings** for the rest. Left bars show losses and right bars show gains. Check the quote dates because markets can update on different days. |
| How has my balance changed? | History starts on **Net worth** over **6M**. Pick an asset and range, then tap or hover over the chart for a daily value. The date after “through” is the latest snapshot shown. The current balance can be newer. **US Stocks** starts on the first day the snapshot recorded it separately. Before that day **Indian Stocks** includes any US stocks you held, so it can drop on the day the split starts. **Mutual Funds**, **Indian Stocks**, **US Stocks** and **ESPP** also show a dashed **Invested** line from the first snapshot that recorded it; the gap between the lines is your P&L. |
| Where is my money? | Select an allocation segment or its label to narrow **Portfolio breakdown**. Select it again or choose **All assets** to reset. Open a row or phone card for details. |
| How do portfolios compare? | Expand **By portfolio** for mutual funds, stocks and employee investments. The family total appears when multiple portfolios are in scope. This comparison excludes NPS, which contributes to the headline daily change. |

**Why the numbers differ.** A savings deposit increases net worth without creating a market gain. The history caption includes deposits and withdrawals between snapshots. **1 Day Change** measures price movement on current positions. **Total assets** in the ring includes only positive balances, before card dues.

For listed employee shares, record sales and deliveries in the employee ledger. Avoid entering the same shares again under Stocks. Private valuations, undelivered purchases and employee wallet cash have no daily market comparison. If a listed position lacks a comparable quote, check **Settings → Data check**. A new listing needs two recorded prices.

## Savings and daily balances

Open **Savings → Accounts** to see the latest saved balance for each account. Select a row or phone card to edit it. **Last updated** shows when you saved that account. **Total savings** includes overdrafts. The coloured bar compares positive balances and appears when at least two accounts have positive balances and amounts are visible.

Open **Savings → History** to see daily totals for the selected portfolios, including zero and overdrawn balances. As on Overview, the chart opens on **6M**. Choose **1M**, **3M**, **6M**, **1Y** or **All**, then tap or hover over the line to see a date and amount. If the chart needs more history, try **All**. It needs snapshots from at least two different days.

**Why does the chart differ from Total savings?** The amount above the chart comes from the date marked **Snapshot on**. Editing an account changes Total savings immediately. The chart reflects the edit once the next daily snapshot is available. Refresh fetches existing snapshots without creating one.

## Refresh and Reload

Tap **Refresh** in the header to fetch portfolio data and check for an app update. You can leave the app open. The spinner tracks the data refresh, so the update may still be downloading after it stops. When the banner says **A new version of the app is ready**, finish any edits and choose **Reload**. If you were offline, reconnect and tap Refresh again.

## Mobile controls

The portfolio picker sits to the right of the page title. The bottom navigation hides while the keyboard is open. Pinch to zoom when you need a closer look. Double-tapping no longer zooms the page.

Choose **Settings → Theme → Accent colour** to change the header, navigation and buttons. This browser remembers the accent separately from light or dark mode.

## App lock

Settings → App lock asks for a 6-digit PIN when the app has been idle. Set it up separately in each browser and in the home-screen app.

1. Choose **Turn on app lock** and enter the PIN twice, one digit per box. To correct a full row, select it and type again.
2. Choose the idle time under **Lock after** (5 minutes by default). Time with the app closed or in the background counts.
3. Optional: choose **Use Face ID or fingerprint** and confirm on the device. This saves a passkey named Portfolio Tracker in your password manager. It only unlocks this browser.

**Lock now** locks at once in every tab of this browser. Anything typed in an open form is still there after unlocking. If you forget the PIN, choose **Forgot PIN? Sign out** on the lock screen, sign in by email and set a new PIN in Settings. Five wrong PINs in a row do the same. Signing out ends your sessions on all devices.

**Change PIN** and **Turn off** ask for the current PIN. Wrong entries there count towards the five. An ordinary sign-out keeps the PIN for your next sign-in on that browser. Clearing the site's data removes the PIN and signs you out. After turning off Face ID or fingerprint, delete the Portfolio Tracker passkey from your password manager if it is still listed.

The lock covers the screen of a device left unattended. Choose a PIN you do not use for your bank or phone, and see its [limits](SECURITY.md#app-lock).

## Mutual-fund transactions from CAMS CAS

For monthly automated mailback and daily Gmail import on Linux, see the [CAMS server setup](../scripts/tools/cams/README.md). To request and review a statement in the app, use Sync from CAMS below.

### Sync from CAMS

Open **Mutual funds › Holdings actions (⋯) › Sync from CAMS** (also on the empty Mutual funds page). The option appears once the selected portfolio, or any portfolio under All, has a CAMS connection in Settings › Connections ([runbook](RUNBOOK.md#set-up-the-cams-sync-job)).

1. Check the **portfolio** and choose **Statement from**. The portfolio is the selected one; under **All portfolios** choose one of those connected to CAMS. Its saved email and passwords are used. For a portfolio's first sync, choose a date before its first investment: XIRR needs every purchase. Under **Run on**, choose GitHub Actions (starts right away) or My server (starts when your server next checks; it needs its own [setup](../scripts/tools/cams/README.md#syncs-queued-by-the-app)). Then choose **How to request**:
   - **I'll request it myself** (the default): also choose **Statement to**, open the CAMS form from the link, and enter Detailed, a specific period with exactly those two dates, With zero balance folios, and the email and PDF password saved for this portfolio in Settings › Connections. Select **Look for the email** before or after you submit the form. The job never opens the CAMS site.
   - **Request it for me**: select **Request statement** and the job fills in the CAMS form. CAMS may refuse it; use the other option then, not another try.
2. A card below the Mutual funds summary shows progress. It appears only for the portfolio you chose, so select that portfolio if All or another one is in view. CAMS usually emails the statement within a few minutes, and you can leave the page. If the email is late, the run stops after 10 minutes. **Check again** (15 minutes after the last run) looks for it without asking CAMS for another one. Sync from CAMS offers the same check while a statement is awaited; tick **Request a new statement instead** only if you need different dates or the email never came. If the card says an email was skipped, it gives the reason, such as another period: request the statement again with the right details. The job can ask CAMS every 30 minutes per portfolio; a statement you request yourself can be started at any time unless a sync began in the last 15 minutes and is still in progress.
3. When it says **Statement ready**, select **Review import**. The preview shows each fund and folio as New, Update or No change, with the previous units and invested amount where they differ. Nothing is saved until you select **Import holdings**.

- Matching funds take the statement's closing units and cost. Closed folios are included with zero units.
- Funds missing from the statement stay unchanged.
- A saved transaction that the statement now gives a different type (a parser update can turn a redemption into a reversal) is updated, not added again.
- **Already in this portfolio under another entry** marks a New row for a fund you already hold. Importing it adds a second entry, usually because the existing one has a different folio. Cancel, correct the folio on the existing fund, then sync again.
- If you add, change or delete a matched fund after the statement arrives, the import may be refused. Sync again.
- New funds show a value and XIRR after the next NAV run, or Run now in Settings.
- With one portfolio selected, the last import shows under **Invested** as a small chip.

### Import a statement file

Use the local CLI for an original **CAMS detailed CAS PDF**; the PDF and its password stay on your machine. Summary CAS PDFs, MF Central statements, reprinted PDFs and KFintech/NSDL/CDSL files are not supported. The importer asks for one portfolio for the whole CAS statement, then previews positions and transaction counts before writing. It writes only after `--apply` and typing `IMPORT`.

Set up the Python environment once (Scripts setup in [AGENTS.md](../AGENTS.md#commands-keep-this-list-current)). Put the Supabase project URL and service-role key in the git-ignored `scripts/.env.prod` (copy `.env.prod.example`, restrict it with `chmod 600`; the tools refuse it otherwise) or provide them in the process environment. Never put the key in the browser or share it. From the repository root:

```sh
cd scripts
.venv/bin/python -m tools.import_cas /path/to/original-cams-statement.pdf
.venv/bin/python -m tools.import_cas /path/to/original-cams-statement.pdf --portfolio Me
```

The first run is preview-only. Add `--apply` to preview again, then confirm.

- **Portfolio:** every folio in the PDF goes to one portfolio. With several active portfolios, choose once when asked or pass `--portfolio PORTFOLIO_NAME` (the portfolio ID also works). Transactions already assigned to another portfolio are rejected.
- **Matching:** a fund matches by AMFI `scheme_code` and folio, with spaces removed from folio numbers. If several positions match a manual holding with a blank folio, set its folio in the app and preview again.
- **What changes:** matching funds take the statement's closing units and cost and keep their `scheme_name`. Your manual edits stay until the next import. Funds absent from the statement are not deleted or zeroed. Closed positions are included with their history, and with zero units and cost.
- **Repeat imports are safe:** saved transactions are matched and older ones are kept.
- **Stamp duty** is saved on its purchase, so the app shows the full amount paid (₹1,999.90 + ₹0.10 = ₹2,000). STT and miscellaneous transactions are skipped. If a day has a different number of purchases and stamp duty lines, that day's duty is not saved. The preview counts those lines, and the open positions whose purchases still do not add up to the CAMS cost. For transactions imported before stamp duty was saved, import a statement that covers their dates again: it fills in the duty and adds no duplicates.
- **Errors stop everything:** a parser reconciliation warning, or an open position without a cost, stops the whole import before writing.

### Read a fund's returns, units and tax

- **XIRR** includes open and closed positions in the selected portfolios. **Live XIRR** uses open positions only and also counts their switch-ins and switch-outs. **Include closed positions** shows closed holdings without changing either return.
- Open a fund row or card for its folio, folio XIRR and imported transactions. Open positions show the P&L; closed ones show total invested and total redeemed. Purchases, SIP purchases and switch-ins read Buy; redemptions and switch-outs read Sell.

Open a fund to see how many of its units are long term and short term, and the profit or loss on each. **Units are not split** means one of these:

- **The fund's type is unclear:** its AMFI category does not settle the holding period, as with balanced advantage funds and domestic funds of funds. Units held up to 12 months still count as short term, and units bought before 1 April 2023 as long term, because every fund type agrees on those. Every fund is unclear until the NAV job has saved its category.
- **The purchase date is not in the imported history:** import a statement that starts before your first investment. Units received in a fund merger stay here, because the statement does not carry their original dates.
- **The history does not match the units you hold:** sync or import again so the transactions and holding agree.

**Est. LTCG Tax** and **Est. STCG Tax** estimate the tax on those gains if you sold the units today. For debt and other non-equity funds, set each person's slab with the pencil under Settings › Portfolios; until then STCG tax reads “Slab rate”. They leave out cess, surcharge and the ₹1.25 lakh yearly exemption for equity funds. They are not a tax computation. Check with a tax adviser before relying on them for a return.

Review the imported activity in [SIP & Redemptions](UI_SPEC.md#sip--redemptions) under Investments on desktop or More on phones. The report uses the existing CAMS ledger and updates after a refresh. SIP invested includes both regular purchases and SIP instalments. Redeemed and Switched out show separate amounts. Open a month or year to drill into individual portfolios, funds and folios.

### Where your fund money is

Mutual funds › **Allocation** shows how the current value splits into equity, debt, hybrid and other groups, and into categories such as Flexi Cap or Liquid. **Details** on a category lists its funds.

A fund under **Not classified** has no AMFI category yet. Check that it has the right AMFI scheme code; the category arrives with the next Fetch NAV run.

## Indian stocks

### Import Indian stock holdings

Open **Indian stocks › Holdings actions (⋯) › Import CSV** and choose the destination portfolio. Pick your broker's holdings CSV, review the holdings, then select **Import holdings**. You can also import from the empty Stocks page.

The CSV must contain **Instrument** (the NSE trading symbol), **Qty.**, **Avg. cost** and **Invested**. Include one row per symbol and use INR for both cost columns. The app keeps the invested amount from the file and uses its own price data to calculate current value, P&L and daily change. New symbols get a quote when the Prices job can find them.

The preview marks new symbols and matches in the selected portfolio. Every row starts ticked. A match reads **Already held**: while ticked, its quantity and cost are replaced; untick it to leave it as it is. At least one row must stay ticked. Under **Missing from CSV**, each existing holding absent from the file defaults to **Keep**. Select **Delete** for any holding you want to remove. **Import and delete** applies the reviewed additions, updates and removals together. Fix any reported row errors and select the corrected file again before importing.

### Sync from Kite (Zerodha)

Open **Indian stocks › Holdings actions (⋯) › Sync from Kite** (also on the empty Indian stocks page). The option appears once the selected portfolio, or any portfolio under All, has a Zerodha connection in Settings › Connections ([runbook](RUNBOOK.md#set-up-sync-from-kite-once-per-zerodha-account)). Check the **portfolio** and select **Continue to Zerodha**. The portfolio is the selected one; under **All portfolios** choose one of those connected to Zerodha. Log in at Zerodha with that portfolio's account. You come back to the same preview as the CSV import, with the source shown as Kite. The portfolio cannot be changed there. Nothing is saved until you select **Import holdings**.

- Quantity includes T1 shares (bought but not yet delivered), as Kite's Holdings page shows. Holdings with no shares are skipped.
- Average cost is Kite's average price, and invested is quantity × average cost.
- Holdings Kite reports on BSE are imported like any other. If the Prices job finds no price for a symbol, Stocks marks it with "No price available". Set a manual price in Settings if needed.
- The result (how many holdings were imported or deleted) appears as a notification.
- Each portfolio's last sync is saved and shared across your devices. With one portfolio selected, Indian stocks shows the last sync under **Invested** as a small chip with a sync icon (for example "Today, 11:04 AM", "Yesterday, 9:12 PM" or "2 Dec, 11:04 AM"); hover it for the full date. The Sync from Kite dialog shows the portfolio's last sync.
- Existing holdings that Zerodha no longer reports appear under **Missing from Zerodha**, set to Keep. Choose Delete for any you sold.
- Zerodha requires a fresh login every day, so each sync starts at the Zerodha login page.

### Trades

**Indian stocks › Trades** keeps the buys and sells behind your holdings and works out a yearly return (XIRR). Trades sit beside the holdings: adding, importing or deleting them never changes a holding, net worth or the daily history.

Choose **Trade actions (⋯) › Import trades CSV**, pick one portfolio for the file, review the rows and select **Import**. **Download template** gives a file with the headers.

```csv
segment,tradingsymbol,quantity,price,order_execution_time,trade_type
EQ,SAMPLEIN,10,529.45,03-10-2024,buy
```

- Column order, extra columns, and upper or lower case do not matter. When the file has `instrument_id`, `trade_id`, `order_id` or `external_trade_type`, they are saved with each trade. Other columns, such as `client_id`, `exchange` and `pledged`, are ignored and never saved.
- Use the file as downloaded. A spreadsheet can shorten a long `order_id` to something like `1.72793E+18`, and the import refuses such a row.
- Dates are day first: `03-10-2024` is 3 October 2024. `DD/MM/YYYY` and `YYYY-MM-DD` also work. A time after the date is dropped.
- Only `EQ` rows are imported. The dialog says how many rows of other segments are left out.
- Quantity must be above zero with at most four decimals. A price with more decimals, such as an average price, is rounded to four. A buy at price 0 is imported as free shares (bonus or split); a sell needs a price. The date cannot be in the future. If any row has a problem, nothing is imported and the dialog names the rows to fix. Files can be up to 1 MB.
- A row reads **Already saved** and is unticked when the portfolio already has a trade with the same symbol, date, side, quantity and price, so overlapping files are safe. Matches are counted: two equal fills in the file against one saved trade import one.
- Every row is a trade of its own, even when two rows have the same IDs and values.
- With both `order_id` and `trade_id`, a saved trade is recognised by those IDs, even after you edit it. If different trades in the file share an ID, such as a placeholder `0`, the IDs are saved but not used to match.
- To add the IDs to trades imported earlier without them, import the same file again and choose **Add IDs**. Nothing is added twice.
- Without those IDs, an edited trade no longer matches its row, so importing that file again would add it a second time.

Import the full history of each portfolio. A stock gets an XIRR only when its trades add up to the shares you hold; otherwise a warning beside the symbol gives both counts. The warning in the XIRR summary names every stock left out and why: its trades leave shares that are not in your holdings, the share counts differ, it has no trades, or it has no price. Common causes, each fixed with **Add trade** or by editing a trade:

| Cause | What to enter |
|---|---|
| Bonus shares or a split | A buy of the extra shares at price 0, on the day they arrived |
| IPO allotment | A buy at the issue price |
| The symbol changed | Nothing, when the old and new trades have the same `instrument_id`: they count as one stock, and the older ones read “Traded as” the old symbol. Otherwise, map the old symbol: **Trades › ⋯ › Map symbols › Add mapping**, with the trade symbol (`OLDSMPL`) and the holding symbol (`SMPL`). It applies to every portfolio and to later imports, and deleting it undoes it |
| Shares bought before the file starts | The missing buys |

XIRR leaves out brokerage, taxes and dividends.

## US stock wallet and trades

Open **US stocks**. Use **Wallet** to record USD deposits, withdrawals and dividends and **Trades** to record buys and sells. Choose a portfolio for each write. **Holdings** shows saved share quantities and remaining cost. Saving, editing, deleting, or importing trades reconciles those rows automatically.

For a portfolio with existing manually entered US positions, choose **Start fresh with a US ledger**, review the holdings count, and select **Replace holdings**. This removes that portfolio’s existing US holdings. Import complete wallet and trade history for the account you want to track from zero. Existing snapshots retain their former values.

- **Import wallet CSV** accepts Transaction Date, Bank Used, Money Movement, INR Amount, GST Charged, TCS Charged(Indicative), Bank Fixed Fee, Exchange Rate, USD Amount, and Broker. Use ISO dates (`YYYY-MM-DD`), Deposit or Withdrawal, and positive USD amounts. Use `-` or leave an optional charge blank if the statement omits it. The USD amount is used exactly as reported.
- **Import dividend CSV** is available in **Wallet**. It reads the same INDmoney file as [Dividends](#import-dividends): Name, Symbol, Date, Exchange Rate, USD Amount, INR Amount, USD Amount after Tax, and INR Amount after Tax. INDmoney fills USD Amount after Tax with the tax itself (about 25% of USD Amount), so the wallet is credited with USD Amount less that figure. If the column adds up to at least half of USD Amount over the file, it is read as the amount after tax instead. The preview shows gross, tax and net. Exchange Rate is saved as the credit-date rate. Name and the INR amounts are not saved. The earlier broker layout (Symbol, Name, Date of Credit, ($) Gross Dividend, ($) Tax Withheld, ($) Net Dividend) still works. A credit imported from one layout is not recognised as already saved in the other, so after **Preview** new rows for a stock and date already in the wallet read **Same date saved**. Untick them if they are the same payment, or the cash is counted twice. Review the credits in the preview and apply them to the selected portfolio. The Dividends view in Wallet shows gross, tax, and net amounts, and the Wallet balance in the summary includes the reported net USD credits.
- **Import trades CSV** accepts Trade Date, Ticker, Side, Quantity, ($) Price, ($) Amount, ($) Commission, Status, and Broker. Use Buy or Sell and supply the gross amount before commission. Include executed trades only. Status, Broker, and Bank Used are ignored.
- Preview each file before applying. Rows keep the order of the file. After Preview, rows already recorded read **Already saved** and are unticked. Tick one to add another identical entry, or untick a new row to leave it out, then select **Preview** again. Keep same-day trades in execution order. A sale requires enough shares on its date. Files can arrive in either order and a negative wallet balance indicates missing or inconsistent cash history.

To edit an open US position, choose **Edit** on the holding and enter the effective date and closing share count. The override changes the quantities of the remaining lots proportionally and keeps their cost and buy commission. Edit or delete a saved entry under **Recorded overrides**.

To record one dividend by hand, open the ⋯ menu in **Wallet** and choose **Add dividend credit**. Enter the symbol, credit date, and the gross, tax withheld and net USD amounts (0 if no tax was withheld). The net amount is what is added to the wallet balance. Name and exchange rate are optional. If you later import a CSV with the same payment, it may not be recognised as already saved: untick rows that read **Same date saved**.

In **Wallet → Dividends**, open a credit with **Edit** to set or clear its optional **Exchange Rate (INR per USD)** for the credit date. The rate does not change the USD credit or cause repeat imports to create duplicates.

With **₹** chosen in the **$ | ₹** switch on the US stocks tab row, the app converts each position’s remaining USD cost and average price using its portfolio’s recorded deposit and dividend rates, weighted by the USD credited after withholding. Credits without a rate are left out of the average. Editing a credit can change the weighted rate for the portfolio. Current value, latest price, and day change use the latest USD/INR quote. P&L compares current value with the wallet-based INR cost. Portfolios without recorded funding rates show an estimate based on the latest quote.

**US Holdings** displays invested principal and buy commission separately in USD or INR. Both amounts come from trades and cover shares still held after FIFO sales. P&L and average cost include buy commission. Sell commissions remain in Trades and the wallet balance.

US wallet cash is included separately in net worth using the latest USD/INR quote. GST, indicative TCS, and bank fees are preserved from the statement for reference.

The **Holdings** summary shows **Total loaded** and **Wallet balance** alongside stock values. Total loaded adds the original deposit amounts in the selected currency. Wallet balance includes deposits, withdrawals, dividends, and trade settlement. With **₹** chosen, the balance is valued at the latest USD/INR quote. **Wallet → Movements** totals subtract withdrawals from deposits and sum each reported charge. **Wallet → Dividends** totals gross, tax withheld, and net credits.

### Sync from INDmoney

Open **US stocks › Holdings actions (⋯) › Sync from INDmoney** to check a portfolio against your INDmoney US account. A portfolio with no US trades can import the holdings. One with US trades can save the sync beside them, without changing them.

1. Select the portfolio at the top of the page first, and the dialog uses it. Under **All**, it uses the only portfolio with a saved Client ID, or asks you to choose between them. If the portfolio's Client ID is saved in Settings › Connections ([one-time setup](RUNBOOK.md#set-up-sync-from-indmoney-once-per-indmoney-account)), type your INDmoney **MPIN** and the 6-digit **Authenticator code**. Both are typed for each sync and never saved. Otherwise, or with **Paste an access token instead**, generate a token on INDmoney's Access Tokens page (linked in the dialog) and paste it. Either way the new token replaces your previous one, including one used by another tool, and expires at 7:00 AM IST the next day.
2. Select **Connect**. Check the INDmoney user ID (and the last digits of the account number, if INDmoney sends one), then select **Compare**.
3. Review the rows that differ. With many holdings the read can take a minute or more, because INDmoney limits requests.
4. Without US trades, tick the holdings to save and select **Import holdings**. Every row starts ticked except those marked **Check by hand**. A ticked row replaces the saved shares and cost. Saved holdings INDmoney did not return appear under **Missing from INDmoney**, set to Keep.

Imported holdings have INDmoney's average price, but no purchase dates or buy commission. Rupee cost is an estimate at the latest USD/INR rate, and Schedule FA still needs the trades. The import also sets the **Wallet balance** to INDmoney's trading cash, in place of any balance worked out from wallet entries. The entries themselves stay. It adds no wallet entry, so **Total loaded** does not change. If INDmoney's cash could not be read, the balance stays as it was. From the next change to that portfolio's wallet or trades, the balance is worked out from those entries again.

**With US trades**, step 4 is **Save sync** instead. It saves every holding and the trading cash, replacing that portfolio's last sync. US stocks then has two views:

- **INDmoney** shows the latest sync. Net worth, Overview and the daily history use it.
- **From trades** shows the holdings and wallet balance worked out from your trades and wallet CSV files. Schedule FA always uses these trades.

Saving a sync never changes trades or wallet entries, and importing a CSV never changes the sync. When shares differ between the two by more than 0.0001, a warning icon beside the switch names the stocks: sync again, or import the latest trades CSV. Smaller gaps are only rounding of fractional shares. Stocks that are not in INDmoney, such as shares at another broker, stop counting in your totals while a sync is saved, so the dialog names them first. Profit can differ between the views, because INDmoney's average price excludes buy commission. A stock new to the app has no value until the next price run.

To go back to trades, open **Sync from INDmoney** for that portfolio and select **Delete** on the first step. Only the saved sync is deleted.

To move to the full history later, open **Trades** or **Wallet**, choose **Start fresh with a US ledger** (it removes the imported holdings), then import the trades and wallet CSV files. Do it in one sitting: US holdings are empty in between.

- **Shares differ**, **Only in INDmoney** and **Only in tracker** usually mean a trade is missing on one side. A portfolio that also holds shares at another broker shows more than INDmoney does.
- **Check by hand** means a holding could not be paired safely, for example after a ticker change.
- Recent trades can take a few minutes to appear at INDmoney. Select **Refresh** to read again.
- Average price and invested amount can differ even when shares match: the tracker uses FIFO and includes buy commission.
- INDmoney's cash balances can overlap, so do not add them up. Only trading cash is ever saved, by **Import holdings** or **Save sync**. If it could not be read, the balance stays as it was.
- If a read fails or is incomplete, nothing is compared. An empty answer does not mean holdings were sold or cash is zero.
- To add missing history, use **Go to Trades** or **Go to Wallet** and import INDmoney's CSV files.

## Dividends

See the [report guide](REPORTS.md) for finding individual entries, filtering by financial year and editing records.

### Import dividends

Open **Dividends › Dividend actions (⋯) › Import CSV** (also on the empty Dividends page), choose one portfolio for the file, then review the rows and select **Import**. Three layouts are recognised from the header row. Column order, extra columns, and upper or lower case do not matter.

| File | Columns |
|---|---|
| App template (**Download template** in the dialog) | `Market,Symbol,Date received,Amount (INR),Amount (USD)`. Market is `IN` (or `India`) or `US`. Amount (USD) is required for US and blank for India |
| Zerodha Console dividend report, saved as CSV | `Symbol,Ex-date,Qty,Dividend per share,Total dividend`. Rows are Indian dividends. A `#` or `6` at the end of a symbol is dropped. Quantity and dividend per share are not stored |
| INDmoney US dividend report, saved as CSV | `Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax`. The shorter `US`, `INR`, `US after Tax` and `INR after Tax` also work. Rows are US dividends. Name is not stored |

- Write dates as `YYYY-MM-DD`, `DD-MM-YYYY` or `DD/MM/YYYY` (always day first). Amounts must be above zero with at most two decimals. INDmoney amounts are rounded to two decimals instead.
- For INDmoney, **USD Amount** and **INR Amount** (before US tax) become the dividend, so totals and Schedule FA use them. INDmoney's after-tax columns hold the tax itself, so the app takes them off the dividend to get the after-tax amounts (a file whose columns really are after tax is recognised and kept as is). The after-tax amounts and exchange rate are saved with the entry and can be edited there. After tax can be zero for a dividend of a few cents. A row whose USD or INR amount is zero is left out, and the dialog says how many.
- If any row has a problem, nothing is imported. The dialog names the rows to fix. If the columns are not recognised, it lists the headers it found, so a wrong file, a title row above the headers or a separator other than a comma is easy to spot. A file you edit has to be chosen again. Files can be up to 1 MB.
- Zerodha's ex-date is used as the date received, so a payment around 31 March can fall in the wrong financial year. Total dividend may be before TDS. Edit the entry if your bank shows something different.
- A row is skipped when the portfolio already has a dividend with the same market, symbol, date and amounts. It reads **Already saved** and is unticked; tick it if it is a separate payment. Untick a new row to leave it out. Rows keep the order of the file. **Select all**, **New** (only new rows), **Saved** (only saved rows) and **Clear all** above the rows set every tick at once; the Indian (**Held** instead of **Saved**) and US stock imports have them too. Matches are counted, so two equal rows against one saved dividend import one.
- After you edit an imported dividend's date or amount, it no longer matches its row, so importing that file again would add it a second time. The same applies to a dividend you typed with a different date or amount.
- This page is separate from the US Wallet, which has its own [dividend import](#us-stock-wallet-and-trades).

## Schedule FA for the income tax return

**Schedule FA** (under Investments, or More on phones) lists the US shares you held at any time in a calendar year, one row per lot, and downloads them as a CSV for Table A3. It covers US stocks, RSU, exercised ESOP and ESPP shares.

1. Choose one portfolio, because a return is for one person, then the calendar year. The page opens on the last completed year; use the arrows for the running one.
2. Choose **⋯ › Fetch prices and rates** the first time, for each new year, after adding older purchases, and again whenever you want the running year up to date. It takes a minute or two, and can run once every 30 minutes.
3. Work through **To check**. *Missing* items leave a cell empty; *Check* items need your judgement.
4. Select a holding to enter its company details. Country, code, address and ZIP start as `United States of America`, `2`, `USA` and `99999`. For broker stocks the name and nature come from Yahoo. If the defaults are right, choose **Accept defaults** in **To check** to confirm the country, code, address and ZIP of every company listed for the year, or **Use defaults** in the company details, then **Save**. RSU and ESPP companies have the same fields in their own form.
5. Choose **⋯ › Download CSV**.

What to know:
- **Filter › Type** shows only the types you tick (stocks, RSU, ESOP, ESPP; one or several), and the totals follow it. The CSV always has every holding, because the return needs them all.
- The running year shows values up to the last finished trading day. Closing balances of shares you still hold stay blank in the page and the CSV. Once the year has ended, fetch prices and rates again and download the final file.
- The date with each peak value is the day its units × closing price was highest in USD. The rupee amount uses that day's rate. Sale proceeds use your actual sale price and the rate on the sale date, so they can be higher than the peak. The sale date is shown with them; if you sold a holding on several days, you see how many and the latest.
- Dividends come only from US entries on the **Dividends** page. Dividends in the US stocks **Wallet** are not read, so enter every payment on the Dividends page too, with the amount before US tax; Schedule FA asks for gross.
- ESPP needs **Payroll FMV per share**, or enough payroll figures to estimate it.
- Not included: broker cash (Table A2), ESPP payroll cash, private companies, and US holdings without dated trades.
- Published guides differ on some details, such as the rate date for dividends. Compare the rows with your broker statement and check the file with a tax adviser before filing.

## PF

On the PF page, create the company with its employment start date and optional exit date first. **Add wage** opens the wage month after that company's last contribution, credited a month after it, with the same amounts, so each later month is usually one tap on Save. **Add interest** records an interest credit by its transaction date (it counts for that date's financial year). Once a company has an exit date, its passbook remains visible but no new wage or interest can be added unless the exit date is cleared.

## PPF and NPS accounts

A portfolio can contain multiple PPF or NPS accounts. Give each account a distinct name within its portfolio and use that same name on its records. **Filter › Account** filters the summary and tabs. Choose **All accounts** to see everything in the current portfolio scope.

### PPF

1. Open **PPF** and choose **Add account**. Pick the portfolio and enter the account name, first investment date, and amount. Save to record the investment and select the new account if its portfolio is in view.
2. For later entries, select **Account** and open **⋯** in the list toolbar for **Add investment** or **Add interest**.
3. Use **Yearly balances** to review deposits, interest, and the closing balance by financial year. Use **Passbook** to review or edit individual entries.

### NPS

1. Open **NPS** and choose **Add account**. Pick the portfolio and enter the account name and first scheme using the units and date from your statement. Save to record the scheme and select the new account if its portfolio is in view.
2. Select the account under **Filter › Account** and choose **Apply**. In the account details above the tabs, use **Add scheme** for the remaining schemes and **Update units** when you receive a new statement.
3. Use **⋯ › Add contribution** in the list toolbar. The form prefills the account when a single account is in view. Use **Yearly contributions** for annual totals and **Contributions** to review or edit individual entries.

## Insurance policies

1. Open **Insurance** and choose **⋯ › Add policy**. Copy the details from the policy document or the latest premium receipt. Enter the premium with GST, for one payment.
2. **Next premium due** is the next unpaid date. For a policy with every premium paid, leave it empty and enter the **Final premium** date. **Final premium** is when premiums stop for good, not when you last paid; leave it empty if you are unsure. A one-time premium needs no due date.
3. After paying, choose **Mark paid**. Set **Paid on** to the day you paid (today unless you change it), correct the amount if it was different, and save. The due date moves to the next period, and health, vehicle and other policies also extend their cover. If the insurer changed the premium or cover at renewal, edit the policy too.
4. To record premiums you paid earlier, open the policy's **Payments** (the history button on desktop) and choose **Add past premiums**. It lists each premium from the start date up to the next due date that has no payment, at today's premium. Each payment date starts at the due date. Correct the dates and amounts that were different, untick any you did not pay, and save.
   - If you paid at another frequency before (for example monthly, then yearly), add that period first: set **Paid** to Monthly, enter the **Amount each time**, set **To** to the end of the monthly period, and save. Then open **Add past premiums** again for the yearly premiums. The policy itself keeps the frequency you pay at now.
   - If you already saved yearly payments for the monthly years, delete those first, or their dates are left out of the monthly list.
5. **Add payment** in the same list records a single payment. Set **Premium due** to the due date of the premium it paid. If one payment covered several months, pick the first of them. It does not move the due date, so use **Mark paid** for the premium that is due now. Use the pencil to correct or delete a payment.

Deleting a policy deletes its payments too. The app sends no reminders.

## Expenses

1. Open **Expenses** and choose **Choose categories**. Untick the ones you do not need and save. Add or rename categories later under **⋯ › Categories and budgets**.
2. To set a budget, select a category there and enter the amount for each portfolio. It applies from the month you are viewing until you change it, so go to January first if it should cover the whole year. Clear the amount to end the budget.
3. Choose **⋯ › Add expense** or **Add income** for each entry. If an expense is refunded, reduce the original entry.
4. For rent, subscriptions or salary, choose **⋯ › Add recurring**. The day of the first date repeats every month. When an item is due, open **Recurring** and choose **Add** or **Add all**. Nothing is added by itself. If you missed a month, go back to it and add it there. Edit a month's entry if the amount was different.

Do not enter investments, SIPs or credit card bill payments as expenses: the purchases on the card are the expenses. Insurance premiums are not copied from Insurance, so add them if they should count.

**Shortcut on an iPhone:** `/expenses?add=expense` opens the Add expense form directly, and `/expenses?add=income` the income one.

1. In the Shortcuts app, tap **+**, add the action **Open URLs** and enter `https://<your site>/expenses?add=expense`.
2. Name it "Add expense", then use its share menu › **Add to Home Screen**. The same shortcut works from Siri, the Action button, Back Tap and the Shortcuts widget.
3. Run it once and sign in. It opens in Safari, which keeps its own sign-in, separate from the app installed on the home screen. Run it again after signing in, because sign-in ends on Overview.

iOS has no supported way for a shortcut to open a page inside the installed app.

A category with entries cannot be deleted. Turn off **Active** to stop offering it. Deleting a recurring item keeps the entries it added.

## Employee equity

1. Add a company in Employee equity. Choose US listed (USD), India listed (INR) or Private (USD or INR). Enter a date with any private value per share.
2. Add the company's award to a portfolio. Add dated tranches and link each recorded vest to its tranche when available.
3. Record the total RSU shares vested before tax, the FMV per share, and the number of shares withheld or sold for tax. Leave the allotment date blank if it matches the vesting date, or enter a later date. For ESOPs, record option vesting, then exercise and share allotment. Enter the historical FX from the statement. If you record actual INR tax on the lot, include any amount paid from sale proceeds.
   - For an RSU vest, enter **Perquisite value in payroll (INR)** from the payslip. Use the value for all vested shares before tax. The app then calculates **INR per USD** as perquisite ÷ (vested shares × FMV).
   - Enter the **Tax rate (%)** applied to the vest, for example 24, 30 or 36. Shares withheld are suggested as vested shares × rate. Change the share count if your broker rounded it. Enter **Actual tax paid (INR)** from your payslip. The form shows shares withheld × FMV × INR per USD for comparison.
   - For example, 10 shares at an FMV of $50 with a ₹42,500 perquisite give ₹85 per USD. At 30%, 3 shares are withheld, worth 3 × 50 × 85 = ₹12,750.
   - The calculated INR per USD rate is locked. To type it yourself, clear the perquisite.
4. Record the sale with quantities for each lot and any cashless exercise or tax deductions in the sale currency. Edit the sale to add the INR bank credit and date when available.
5. Reconcile held shares against the broker statement and actual receipts against the bank. Enter shares managed by this ledger once under Employee equity so they contribute once to Overview.

### ESPP

1. In **Employee equity › ESPP**, choose or add a company, then add a wallet for that company and portfolio. Use the currency shown on payroll. Choose a shared balance for pooled deductions or separate balances when payroll tracks the offerings individually.
2. Add an offering for each enrollment. Fill its start and end dates and expected purchase dates. The six-month suggestion fills editable dates from the offering start. Select the offering explicitly when recording each purchase.
3. Enter dated payroll deductions in **Wallet**. You can use an opening balance on the tracking start date. Record refunds when paid, use carry-forward to move funds between offerings, and enter corrections with a reason. Compare the end-of-day ledger balance with the statement under **Reconcile to statement**.
4. In **Purchases**, enter the broker's date, shares, price and currency. Enter the amount used from the wallet after any refund and the debit posting date. Either record a linked refund with its own date or record it separately in Wallet. Purchases dated before the wallet start can be added with documented cash cost. Add the share delivery date when confirmed.
5. Enter the payroll-reported gain in INR. Payroll FMV, payroll FX and rate date, and the cost deducted by payroll can be filled later. The implied funding rate uses INR debited and the USD share cost when fees are absent. The gain comparison uses the payroll inputs. An FMV estimate shows its cost assumption. Enter any documented tax basis as the total INR amount for the purchase lot.
6. Under **Taxation**, choose **Sell to cover** for automatic tax sales. Enter gross shares bought and the number sold for tax, including fractions. For example, 100 bought and 8 sold leaves 92 for delivery. Do not enter those 8 again under Sales. Choose **Salary deduction** when you keep all shares. Older purchases use this method automatically.
7. For either method enter **Actual tax deducted (INR)** from payroll when available. Until then, sell-to-cover estimates use shares sold × payroll FMV × payroll INR per USD (1 for INR). The estimate approximates the value of shares sold and can differ from the deduction. Leave unknown amounts blank. Enter zero only for a confirmed zero deduction.
8. Under **Sales**, select delivered ESPP lots and enter fees and the INR bank credit when known. If shares are already tracked in Stocks, reduce the overlapping holding after reconciling the lots with the broker.

#### Reconciling ESPP tax

Open **ESPP → Purchases** and select the wallet and offering you want to check. Keep the full **Payroll-reported ESPP gain (INR)** for either tax method. The gain is the amount added to salary. **Actual tax deducted (INR)** is the amount payroll withheld. **Reported tax basis for all shares (INR)** is a separate figure used to calculate gains on later sales.

| Example for 100 shares bought | Salary deduction | Sell to cover |
| --- | --- | --- |
| Shares sold for tax | Field hidden | 8 |
| Net shares delivered | 100 | 92 |
| Shares held after you later sell 20 | 80 | 72 |
| Shares to enter under Sales | 20 | 20 |

For the sell-to-cover example, a payroll FMV of $120 and an exchange rate of ₹85 per USD give an estimated tax of **8 × 120 × 85 = ₹81,600**. If payroll confirms **₹80,950**, open the same purchase, enter that amount under **Actual tax deducted (INR)** and save. The purchase moves from the estimated total to the confirmed total. The share count stays the same.

The **Total tax deducted** card includes confirmed amounts for the selected portfolios and company across all wallets and offerings. The Purchases summary follows the additional wallet and offering filters.

**Purchases with tax unavailable** counts entries with neither a confirmed deduction nor enough information for an estimate. For salary deductions, enter the actual amount from payroll when available.

If you change an existing purchase to sell to cover, check for any automatic sale already entered under **Sales**. Counting it twice understates your holdings. The tracker rejects edits when tax shares plus recorded sales exceed the gross purchase.

#### Checking ESPP investment cost

In **Purchases**, compare **Original cash cost** with **Cost of shares held**. The tracker uses the INR wallet debit when available, then the documented INR cash cost. For an INR trade without either figure, it uses the purchase price times the shares bought plus fees.

With **Sell to cover**, the broker uses the proceeds to pay tax. The tracker spreads your full contribution over the shares you receive. Enter the units sold to reduce the share count. Confirming the INR deduction updates **Total tax deducted** without reducing your profit a second time.

For a separate example, suppose you pay ₹10,000 for 100 shares. The broker sells 8 for tax. You later sell 23 yourself. Assume a constant price of ₹150 and no sale fees.

| Figure | After delivery | After selling 23 |
| --- | ---: | ---: |
| Shares held | 92 | 69 |
| Original cash cost | ₹10,000 | ₹10,000 |
| Cost of shares held | ₹10,000 | ₹7,500 |
| Current value | ₹13,800 | ₹10,350 |
| Unrealized P&L | ₹3,800 | ₹2,850 |
| Realized P&L | ₹0 | ₹950 |

The 23 shares you sold represent one quarter of the 92 delivered, so the sale uses ₹2,500 of the original cost. Subtract that from ₹3,450 in proceeds to get ₹950 realized profit. The remaining ₹7,500 is the cost shown under **Unrealized P&L**.

For **Salary deduction**, all 100 shares receive their share of the original cost. In both methods the separately reported tax basis remains based on the gross purchase.

## Credit card bills

Open **Credit cards → Yearly** to compare January through December. Choose the year and optionally filter by card. A dash means the amount is unknown. ₹0 means a zero amount was recorded. Payments count towards the statement month, even if you pay in the next year. Select a month to open **Monthly** and manage all its bills.

1. On **Credit cards**, choose **⋯ › Add card**. Set the portfolio, statement day and due day. If the due day falls on or before the statement day, the payment falls in the following month.
2. Select the **statement month** using the arrows. The calendar icon returns to the current month. Open **⋯** and choose **Create this month's bills** or the command for the selected month. It appears when at least one active card has both days set and needs a bill. Existing bills are left alone.
3. Choose **Enter amount** when a statement arrives. Until then it counts towards **Awaiting statement** and contributes nothing to the monthly amounts.
4. For a partial payment, choose **Edit** and set **Paid so far** to the cumulative amount paid. If you already recorded ₹500 and pay another ₹200, enter ₹700. Choose **Mark paid** to record full settlement today. If that was a mistake, choose **Undo** in the message that appears. Use **Edit** to correct the payment date or amount.

**Reading the totals.** Suppose a December statement is ₹4,000 and you pay ₹700 in January. December shows ₹4,000 billed, ₹700 paid and ₹3,300 pending. If an earlier bill still has ₹500 outstanding and there are no other bills, **Total pending** at the top is ₹3,800. Switching months changes the three figures beside **Bills**. The top summary covers all months in the selected portfolios.

## Loading with CSV or SQL

Use Supabase's table editor (CSV import) or SQL editor. Load in this order, because later tables point to earlier ones:

1. `portfolios`
2. `mf_holdings`, `stock_holdings` (Indian stocks), `savings_accounts`, `pf_companies`, `ppf_entries`, `nps_holdings`, `nps_contributions`, `fixed_deposits`, `insurance_policies`, `stock_trades`, `dividends`, `credit_cards` (each needs a `portfolio_id`), and `expense_categories` (no portfolio)
3. `pf_entries` (company and portfolio should match `pf_companies`; an entry also creates missing company metadata), `insurance_payments` (needs a `policy_id`), `card_bills` (needs a `card_id`), and `expense_budgets`, `recurring_expenses` and `expense_entries` (each needs a `portfolio_id` and `category_id`)

Use the app or its importers for mutual-fund transactions, US stocks, and employee equity.

### Set owner_id

The dashboard and SQL editor run without a logged-in user, so the default `auth.uid()` is empty there. Always supply `owner_id` yourself: your user UUID from Supabase > Authentication > Users. Rows without the right `owner_id` are invisible in the app (RLS) or rejected.

### SQL snippets (replace `OWNER_UUID`)
```sql
-- 1. portfolios
insert into portfolios (owner_id, name, sort_order) values
  ('OWNER_UUID', 'Me', 1),
  ('OWNER_UUID', 'Wife', 2);

-- 2. mutual funds (portfolio looked up by name)
insert into mf_holdings (owner_id, portfolio_id, scheme_code, scheme_name, folio, units, invested)
select 'OWNER_UUID', p.id, v.code, v.name, v.folio, v.units, v.invested
from (values
  ('120503', 'Example Fund - Direct Growth', '1234567', 100.123, 50000.00)
) as v(code, name, folio, units, invested)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- Indian stocks (US positions come from the trades you import in the app)
insert into stock_holdings (owner_id, portfolio_id, market, symbol, name, currency, quantity, invested)
select 'OWNER_UUID', p.id, 'IN', 'SAMPLEIN', 'Sample Industries', 'INR', 10, 25000
from portfolios p where p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- savings
insert into savings_accounts (owner_id, portfolio_id, bank, balance)
select 'OWNER_UUID', p.id, 'HDFC', 100000
from portfolios p where p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- PF: monthly contributions (wage month Jan..Dec + year, and the date credited) and an
-- interest credit (no wage month, pension 0; it counts for the financial year of its date)
insert into pf_entries (owner_id, portfolio_id, company, contribution_type, wage_month, wage_year,
                        transaction_date, employee_amount, employer_amount, pension_amount)
select 'OWNER_UUID', p.id, v.company, v.kind, v.wage_month, v.wage_year, v.credited::date,
       v.ee, v.er, v.eps
from (values
  ('Acme Pvt Ltd', 'monthly', 'Sep', 2026, '2026-10-08', 7200, 5562, 1638),
  ('Acme Pvt Ltd', 'monthly', 'Oct', 2026, '2026-11-08', 7200, 5117, 2083),
  ('Acme Pvt Ltd', 'interest', null, null, '2026-08-20', 18240.50, 14110, 0)
) as v(company, kind, wage_month, wage_year, credited, ee, er, eps)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- PPF: deposits (investment) and the yearly interest credit, per account
insert into ppf_entries (owner_id, portfolio_id, account, entry_type, entry_date, amount)
select 'OWNER_UUID', p.id, v.account, v.kind, v.on_date::date, v.amount
from (values
  ('SBI PPF', 'investment', '2025-04-05', 150000),
  ('SBI PPF', 'interest', '2026-03-31', 10650.50)
) as v(account, kind, on_date, amount)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- Dividends: one row per credit. amount_usd only for US stocks (and required there)
insert into dividends (owner_id, portfolio_id, market, symbol, paid_on, amount_inr, amount_usd)
select 'OWNER_UUID', p.id, v.market, v.symbol, v.paid_on::date, v.inr, v.usd
from (values
  ('IN', 'SAMPLEIN', '2026-06-11', 1250.50, null::numeric),
  ('US', 'SMPL', '2026-09-11', 6890.15, 82.40)
) as v(market, symbol, paid_on, inr, usd)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- Fixed deposits: one row per FD (compounding defaults to quarterly)
insert into fixed_deposits (owner_id, portfolio_id, bank, start_date, maturity_date, principal, rate, compounding)
select 'OWNER_UUID', p.id, v.bank, v.start_on::date, v.matures_on::date, v.principal, v.rate, v.compounding
from (values
  ('SBI', '2026-01-15', '2027-01-15', 200000, 6.80, 'quarterly'),
  ('Post Office TD', '2026-04-01', '2031-04-01', 100000, 7.50, 'payout')
) as v(bank, start_on, matures_on, principal, rate, compounding)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- Insurance: one row per policy (next_due_date is the next unpaid premium)
insert into insurance_policies (owner_id, portfolio_id, policy_type, insurer, plan_name, cover_amount, premium, premium_frequency, start_date, next_due_date, end_date)
select 'OWNER_UUID', p.id, v.type, v.insurer, v.plan, v.cover, v.premium, v.frequency, v.start_on::date, v.due_on::date, v.ends_on::date
from (values
  ('term', 'Sample Life', 'Sample Term Plan', 10000000, 14500, 'yearly', '2022-06-10', '2027-06-10', '2052-06-10'),
  ('health', 'Sample Health', 'Sample Family Floater', 1000000, 28400, 'yearly', '2024-02-01', '2027-02-01', '2027-01-31')
) as v(type, insurer, plan, cover, premium, frequency, start_on, due_on, ends_on)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- NPS: units per scheme (from your statement), then contributions
insert into nps_holdings (owner_id, portfolio_id, account, scheme_class, scheme_code, scheme_name, units, units_as_of)
select 'OWNER_UUID', p.id, v.account, v.cls, v.code, v.name, v.units, v.as_of::date
from (values
  ('My PRAN', 'E', 'SM008001', 'HDFC Scheme E Tier I', 1234.5678, '2026-10-31'),
  ('My PRAN', 'C', 'SM008002', 'HDFC Scheme C Tier I', 456.7890, '2026-10-31'),
  ('My PRAN', 'G', 'SM008003', 'HDFC Scheme G Tier I', 321.0000, '2026-10-31')
) as v(account, cls, code, name, units, as_of)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

insert into nps_contributions (owner_id, portfolio_id, account, contribution_date, contributor, amount)
select 'OWNER_UUID', p.id, v.account, v.on_date::date, v.who, v.amount
from (values
  ('My PRAN', '2026-04-05', 'self', 5000),
  ('My PRAN', '2026-04-05', 'employer', 8123.45)
) as v(account, on_date, who, amount)
join portfolios p on p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- portfolio ids, for CSV files
select id, name from portfolios where owner_id = 'OWNER_UUID';

-- credit cards (bill_day = statement day, due_day = payment day)
insert into credit_cards (owner_id, portfolio_id, name, bank, bill_day, due_day)
select 'OWNER_UUID', p.id, 'HDFC Neu', 'HDFC', 14, 3
from portfolios p where p.owner_id = 'OWNER_UUID' and p.name = 'Me';

-- 3. card bills (statement_month is the first of the month; amount null = statement not received yet)
insert into card_bills (owner_id, card_id, statement_month, due_date, amount, paid_amount)
select 'OWNER_UUID', c.id, date '2026-10-01', date '2026-11-03', 34485, 0
from credit_cards c where c.owner_id = 'OWNER_UUID' and c.name = 'HDFC Neu';
```

### CSV headers (Supabase table editor > Insert > Import data from CSV)
Include `owner_id` and the parent id columns (`portfolio_id`, `policy_id`, `card_id`) with real UUIDs. Open `portfolios` first and copy the generated ids.

| Table | Columns |
|---|---|
| `portfolios` | `owner_id,name,sort_order` |
| `mf_holdings` | `owner_id,portfolio_id,scheme_code,scheme_name,folio,units,invested` |
| `stock_holdings` | `owner_id,portfolio_id,market,symbol,name,currency,quantity,avg_price,invested` (`market` is `IN`, `currency` is `INR`) |
| `stock_trades` | `owner_id,portfolio_id,symbol,entry_date,side,quantity,price` (`side` is `buy` or `sell`), optional `instrument_id,trade_id,order_id,external_trade_type` |
| `stock_symbol_map` | `owner_id,trade_symbol,holding_symbol` |
| `savings_accounts` | `owner_id,portfolio_id,bank,balance` |
| `pf_companies` | `owner_id,portfolio_id,company,start_date,exit_date` |
| `pf_entries` | `owner_id,portfolio_id,company,contribution_type,wage_month,wage_year,transaction_date,employee_amount,employer_amount,pension_amount` |
| `ppf_entries` | `owner_id,portfolio_id,account,entry_type,entry_date,amount` |
| `nps_holdings` | `owner_id,portfolio_id,account,scheme_class,scheme_code,scheme_name,units,units_as_of` |
| `nps_contributions` | `owner_id,portfolio_id,account,contribution_date,contributor,amount` |
| `fixed_deposits` | `owner_id,portfolio_id,bank,start_date,maturity_date,principal,rate,compounding` |
| `insurance_policies` | `owner_id,portfolio_id,policy_type,insurer,plan_name,policy_number,cover_amount,premium,premium_frequency,start_date,next_due_date,last_premium_date,end_date,maturity_amount,nominee,notes` |
| `insurance_payments` | `owner_id,policy_id,paid_on,amount,due_date` |
| `expense_categories` | `owner_id,name,kind` |
| `expense_budgets` | `owner_id,portfolio_id,category_id,from_month,amount` |
| `recurring_expenses` | `owner_id,portfolio_id,category_id,amount,day_of_month,start_month,end_month,paid_by,card_id,note` |
| `expense_entries` | `owner_id,portfolio_id,category_id,spent_on,amount,paid_by,card_id,note` |
| `dividends` | `owner_id,portfolio_id,market,symbol,paid_on,amount_inr,amount_usd`; optional for US: `exchange_rate,amount_usd_after_tax,amount_inr_after_tax` |
| `credit_cards` | `owner_id,portfolio_id,name,bank,bill_day,due_day` |
| `card_bills` | `owner_id,card_id,statement_month,due_date,amount,paid_amount,paid_on,notes` |

### Value rules
- Numbers: plain digits with a decimal point, no `₹`, `$` or commas (`178818.00`).
- Dates: `YYYY-MM-DD`. `statement_month` must be the first day of a month.
- `scheme_code` is the AMFI scheme code (a number). If unsure, leave it empty and fix it later; the app's Data check lists funds without a valid code.
- Stock `symbol` must be the stock symbol or ticker used by the exchange. Documentation samples use fictional identifiers such as `SAMPLEIN` and `SMPL`.
- PF companies: `start_date` is required; `exit_date` is empty for active employment or on/after the start date for exited employment. Use exactly the same company text and `portfolio_id` in `pf_companies` and `pf_entries`. If entries are loaded without company metadata, the database creates it using the earliest wage month (or transaction date for interest), but loading `pf_companies` first preserves the exact employment dates.
- PF entries: `contribution_type` is `monthly` or `interest`. `transaction_date` (`YYYY-MM-DD`, when it was credited) is required. Monthly rows need `wage_month` as `Jan` … `Dec` (exactly these three-letter names) and `wage_year` (e.g. `2025`); interest rows leave both **empty** and have `pension_amount` 0. Fill every amount column, with `0` where there is none: an empty amount is stored as empty and the row is refused. One monthly row per company, wage month and year, and one interest row per company and financial year (of the transaction date, April to March), per portfolio; a second one is refused.
- PPF: `entry_type` is `investment` or `interest`; `entry_date` is `YYYY-MM-DD`; `amount` is more than 0. Use the same `account` name on every row of one account (e.g. `SBI PPF`). One interest row per account and financial year (April to March) per portfolio; a second one is refused. Deposits over ₹1,50,000 in a year are accepted and flagged on the PPF page.
- NPS: one `nps_holdings` row per account and scheme class (`E`, `C`, `G`, or `A`), with the units from your latest statement and its date in `units_as_of`. `scheme_code` is the NPS scheme ID (`SM` + six digits, e.g. `SM008001` for HDFC Scheme E Tier I; listed on NPS Trust's NAV page, npstrust.org.in › NAV, and on your statement); without it the scheme has no NAV and no value. `nps_contributions`: `contributor` is `self` or `employer`, `amount` more than 0, dated `YYYY-MM-DD`; use the same `account` name as the holdings. After each statement, update the units (NPS page › Update units) so value and XIRR stay right.
- Fixed deposits: `start_date` (date of investment) and `maturity_date` as `YYYY-MM-DD`, maturity after the start; `principal` more than 0; `rate` the yearly rate in percent (`7.25`, not `0.0725`); `compounding` one of `monthly`, `quarterly`, `half_yearly`, `yearly`, `payout` (interest paid out; leave it empty for quarterly, which most bank FDs use). Check the FD receipt for the compounding.
- Insurance: `policy_type` is one of `term`, `savings`, `health`, `vehicle`, `other`; `premium_frequency` one of `monthly`, `quarterly`, `half_yearly`, `yearly`, `one_time`. `cover_amount` may be empty only for vehicle and other policies, and `maturity_amount` is for savings policies only. Leave `next_due_date` empty for a one-time premium or when every premium is paid. `insurance_payments` allows one payment per policy and `due_date`.
- Expenses: `kind` is `expense` or `income`; `paid_by` is one of `upi`, `cash`, `debit`, `bank`, `card`, or empty; `card_id` (a saved credit card) only with `card`. `from_month`, `start_month` and `end_month` must be the first day of a month. Amounts are more than 0; an empty budget amount ends the budget from that month.

## After loading
- Compare invested totals per portfolio with your sheet.
- Open Settings › Data check. Before the jobs have run it lists every fund and stock as "no NAV yet" / "without a price"; that is expected.
- Run the NAV and price jobs once (GitHub Actions > Run workflow), then re-run the Data check. Anything still listed needs fixing. Select an item to open the form that fixes it:
  - **Funds without a scheme code** / **scheme codes not found in the AMFI file**: correct `scheme_code`.
  - **Stocks or employee equity lots without a value**. Check the market and ticker, private valuation or USD/INR.
  - **Cards missing a bill day or due day**: set `bill_day` and `due_day`.
- Only active portfolios are checked.
