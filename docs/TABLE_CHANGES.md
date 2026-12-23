# Table and toolbar changes

18 December 2026 · Covers the UI changes from `4139ae8` through `7adc387`.

## What changed

**Short tables now fit their contents.** On desktop, the Mutual Funds panel ends 16px below the table frame, even when filtering leaves only a few rows. Stocks and reports use the same spacing. Long tables scroll inside the panel with the header and any totals pinned. Resizing the window updates the available space.

**Tabs and tables share the earlier SIP layout.** SIP & Redemptions, Dividends, PF, PPF, NPS, RSU/ESOP and ESPP use a rounded table frame on larger screens and separate cards on phones. The tab underline ends at the last tab. Leave 24px between the tabs and adjacent controls, or 16px below the tabs when those controls wrap. Equity actions stay inside the active tab.

**Columns line up across reports.** Text, names and dates align left. Amounts, counts, quantities and percentages align right, including headings and totals. Single-line report rows match Stocks and Mutual Funds in height and first-column position. Long company names and warnings can wrap. PF company names start at the same position as the heading on every line.

**Credit Cards separates monthly totals from the all-month summary.** The month selector shows the date once, with a calendar shortcut back to the current month. Earlier unpaid bills and the selected month share column positions on desktop. Phones show **Total billed**, **Paid** and **Pending** in three equal columns, each amount centred under its label. Both layouts show labelled actions appropriate to the bill’s status. Matching card illustrations connect bills to **Your cards**. See the [Credit Cards specification](UI_SPEC.md#cards-monthly-bill-management) and [payment example](DATA_ENTRY.md#credit-card-bills).

## Find a control

On wide lists, search or tabs lead the toolbar. **Filter**, the current sort and **⋯** stay together on the right. On phones they share a row below search or tabs with touch targets of at least 44px. Only applicable controls appear. The toolbar omits labels such as “2 funds” and “3 stocks”. The Filter badge counts active filters. Totals and market-tab counts remain visible.

| Page | Filters and navigation | Commands under ⋯ |
| --- | --- | --- |
| Mutual Funds | Search, Returns and Positions, including closed positions | Add fund, Export CSV |
| Stocks | Search and Returns within India or US holdings | Add stock and Import CSV for India, Export CSV for either market |
| US Wallet and Trades | Choose the ledger and activity first | Add or import applicable records, including dividend CSV in Wallet. Eligible legacy portfolios can start a US ledger |
| SIP & Redemptions | Monthly offers Year type and Year. Select a period for its portfolio and folio breakdown | Read-only report |
| Dividends | By year → By stock → Entries. Filter by Market, Financial year and Stock | Add dividend and Import CSV from any tab |
| PF | Companies → Passbook. Sort by tenure or filter the passbook by company and financial year | Add company in the toolbar. Open ⋯ on the company for Edit company and, for active employers, Add wage and Add interest |
| PPF | Yearly balances → Passbook. Account scopes the page. Financial year narrows the passbook | Add investment, Add interest, Add account |
| NPS | Account scopes the page. Contributions also offers Contributor and Financial year | Add contribution, Add account. Add scheme and Update units stay with the account |
| RSU/ESOP | Company, Grant type and Grant | Add a company, grant or tranche, or record vesting, exercise or sale according to the tab |
| ESPP | Company, Wallet and Offering where applicable | Manage wallets, add offerings or wallet entries, record purchases or sales |
| Savings | Sort Accounts by name, balance or update time. Choose the date range in History | Add account in Accounts. Select a row or card to edit |
| Fixed Deposits | Use the menu at the list heading | Add FD |
| Credit cards | Choose a statement month in Monthly or filter by card in Yearly | Add card or create missing bills in Monthly. Select a month in Yearly to open it |
| Settings | Open the Export section | Export all data (JSON) |

First-entry shortcuts remain available on empty lists. Commands that act on one record stay with that record. Exports from holdings use the visible rows. Opening ⋯ focuses the first enabled command. Escape closes the menu and returns focus to its button.

## Filter and sort

1. Select **Filter** or the current sort. The same controls open in a centered dialog from 768px and a bottom sheet below 768px. Desktop column headings also sort directly and update the toolbar.
2. Choose a category on the left and an option on the right. Six or more choices, including All, enable case-insensitive search. Each new search starts empty. Related choices update together.
3. Under **Sort By**, select a field. The coloured direction arrow and **Ascending** or **Descending** control sit beside the selected field. Select the direction to reverse it.
4. Review the chips under the title. A changed sort appears first, followed by the selected filters. Use × to reset one choice, then **Apply**. Closing, pressing Escape or tapping outside discards pending changes.
5. **Clear All** immediately restores the current list’s default filters and sort and closes the popup. It keeps the portfolio, search text, active tab and stock market navigation.

## Report details

- **Dividends** now opens individual payments from each stock row or card. Choosing a year limits payments before grouping. The redundant By year hint was removed. By stock retains sorting and defaults to highest rupee receipts. Entries defaults to newest first. Last received and Date received use compact columns.
- **Symbol and Market** are separate. A symbol appears once in the Stock filter without a market suffix. All markets includes both markets for a shared symbol. Opening one market’s row selects that market. Changing markets clears any incompatible symbol.
- **PF and PPF** keep their own drill-down rules. Selecting a PF employer opens its full passbook. Selecting a PPF year keeps the account and opens that year. Returning to Companies clears company and year. Returning to Yearly balances clears only the year.

See the [report guide](REPORTS.md) for examples and the [data entry guide](DATA_ENTRY.md) for imports and account setup.

## Implementation and verification

The shared [ListFilters](../web/src/app/shared/ui/list-filters.ts) replaced the mobile-only component, separate desktop dropdowns and column filter popovers. [ListToolbar](../web/src/app/shared/ui/list-toolbar.ts) combines holdings search with [ActionMenu](../web/src/app/shared/ui/action-menu.ts). [DataTable](../web/src/app/shared/ui/data-table.ts), [report styles](../web/src/app/shared/ui/_report.scss) and [global styles](../web/src/styles.scss) control table frames, scroll limits and spacing. The dividend stock tests use a test ID prefix matcher to avoid generating an invalid Tailwind selector.

| Check | Regression coverage |
| --- | --- |
| Statement totals, partial payments, month navigation, bill actions and alignment on phones and desktop | [Card calculations](../web/src/app/core/calc/cards.spec.ts), [Cards browser tests](../web/e2e/cards.spec.ts) |
| Short panel ends below totals, long lists scroll and keep headers visible | [Mutual Funds](../web/e2e/mutual-funds.spec.ts), [Stocks](../web/e2e/stocks.spec.ts), [SIP](../web/e2e/sip-redemptions.spec.ts) |
| Row height, column alignment, shared symbols and report navigation | [Dividends](../web/e2e/dividends.spec.ts), [PF](../web/e2e/pf.spec.ts), [PPF](../web/e2e/ppf.spec.ts) |
| Search threshold, dependent choices, chip removal and reset | [Passbook filters](../web/e2e/passbook-filters.spec.ts), [ListFilters unit tests](../web/src/app/shared/ui/list-filters.spec.ts) |
| Tab width, control spacing, keyboard access, light and dark themes, 360px layout | [Accessibility](../web/e2e/accessibility.spec.ts) |

The Credit Cards alignment change passed lint, TypeScript, the production build, 471 unit tests and the Cards browser tests on desktop, mobile Chrome and iPhone. The mobile tests measure label and amount positions at 360px and the device width.

The earlier holdings panel sizing change passed lint, TypeScript, the production build and 470 unit tests. The focused browser run had 39 passes, two viewport-specific skips and one iPhone trade-import checkbox failure. That test passed on an isolated rerun. The existing shell stylesheet budget warning remains. See the [UI specification](UI_SPEC.md) for ongoing layout requirements.
