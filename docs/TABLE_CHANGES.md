# Table and toolbar controls

Where to find filters, sorting and commands on each page, and which files and tests cover them. The layout rules are in the [UI specification](UI_SPEC.md#shared-components); the reports have their own [guide](REPORTS.md).

## Find a control

On wide lists, search or tabs lead the toolbar. **Filter**, the current sort and **⋯** stay together on the right. On phones they share a row below search or tabs with touch targets of at least 44px. Only applicable controls appear. The Filter badge counts active filters.

| Page | Filters and navigation | Commands under ⋯ |
| --- | --- | --- |
| Mutual funds | Search, Returns and Positions, including closed positions. Allocation has no filters | Add fund, Sync from CAMS (once set up), Export CSV; on phones, compact rows or detailed cards |
| Indian stocks | Search and Returns | Add stock, Import CSV, Sync from Kite (once set up), Export CSV; on phones, compact rows or detailed cards |
| US stocks › Holdings | Search and Returns. The **$ \| ₹** switch sets the currency | Sync from INDmoney, Export CSV; on phones, compact rows or detailed cards |
| US stocks › Wallet and Trades | Financial year, plus type, stock or side as they apply | Add or import applicable records, including dividend CSV in Wallet. Eligible legacy portfolios can start a US ledger |
| SIP & Redemptions | Monthly offers Year type and Year. Select a period for its portfolio and folio breakdown | Read-only report |
| Dividends | By year → By stock → Entries. Filter by Market, Financial year and Stock | Add dividend and Import CSV from any tab |
| PF | Companies → Passbook. Sort by tenure or filter the passbook by company and financial year | Add company in the toolbar. Open ⋯ on the company for Edit company and, for active employers, Add wage and Add interest |
| PPF | Yearly balances → Passbook. Account scopes the page. Financial year narrows the passbook | Add investment, Add interest, Add account |
| NPS | Account scopes the page. Contributions also offers Contributor and Financial year | Add contribution, Add account. Add scheme and Update units stay with the account |
| Schedule FA | Year arrows. In Holdings, Type (several choices) and sort | Download CSV, Fetch prices and rates |
| RSU/ESOP | Company, Grant type and Grant | Add a company, grant or tranche, or record vesting, exercise or sale according to the tab |
| ESPP | Company, Wallet and Offering where applicable | Manage wallets, add offerings or wallet entries, record purchases or sales |
| Savings | Sort Accounts by name, balance or update time. Choose the date range in History | Add account in Accounts. Select a row or card to edit |
| Fixed deposits | None | Add FD |
| Insurance | Current and Ended tabs, Type and sort | Add policy. Mark paid and Payments stay on each policy |
| Expenses | Month arrows, or year arrows in Year. Month → Entries by category. Entries also filters by Type, Category and Paid by | Add expense, Add income, Add recurring, Categories and budgets from any tab. Add and Add all stay with the recurring items |
| Credit cards | Choose a statement month in Monthly or filter by card in Yearly | Add card or create missing bills in Monthly. Select a month in Yearly to open it |
| Settings | Open the Export section | Export all data (JSON) |

First-entry shortcuts remain available on empty lists. Commands that act on one record stay with that record. Exports from holdings use the visible rows. Opening ⋯ focuses the first enabled command. Escape closes the menu and returns focus to its button.

## Filter and sort

1. Select **Filter** or the current sort. The same controls open in a centered dialog from 768px and a bottom sheet below 768px. Desktop column headings also sort directly and update the toolbar.
2. Choose a category on the left and an option on the right. Six or more choices, including All, enable case-insensitive search. Each new search starts empty. Related choices update together.
3. Under **Sort By**, select a field. The coloured direction arrow and **Ascending** or **Descending** control sit beside the selected field. Select the direction to reverse it.
4. Review the chips under the title. A changed sort appears first, followed by the selected filters. Use × to reset one choice, then **Apply**. Closing, pressing Escape or tapping outside discards pending changes.
5. **Clear All** immediately restores the current list’s default filters and sort and closes the popup. It keeps the portfolio, search text, active tab and page.

## Implementation

[ListFilters](../web/src/app/shared/ui/list-filters.ts) is the shared filter and sort popup. [ListToolbar](../web/src/app/shared/ui/list-toolbar.ts) combines holdings search with [ActionMenu](../web/src/app/shared/ui/action-menu.ts). [DataTable](../web/src/app/shared/ui/data-table.ts), [report styles](../web/src/app/shared/ui/_report.scss) and [global styles](../web/src/styles.scss) control table frames, scroll limits and spacing.

| Check | Regression coverage |
| --- | --- |
| Statement totals, partial payments, month navigation, bill actions and alignment on phones and desktop | [Card calculations](../web/src/app/core/calc/cards.spec.ts), [Cards browser tests](../web/e2e/cards.spec.ts) |
| Short panel ends below totals, long lists scroll and keep headers visible | [Mutual Funds](../web/e2e/mutual-funds.spec.ts), [Stocks](../web/e2e/stocks.spec.ts), [SIP](../web/e2e/sip-redemptions.spec.ts) |
| Row height, column alignment, shared symbols and report navigation | [Dividends](../web/e2e/dividends.spec.ts), [PF](../web/e2e/pf.spec.ts), [PPF](../web/e2e/ppf.spec.ts) |
| Search threshold, dependent choices, chip removal and reset | [Passbook filters](../web/e2e/passbook-filters.spec.ts), [ListFilters unit tests](../web/src/app/shared/ui/list-filters.spec.ts) |
| Tab width, control spacing, keyboard access, light and dark themes, 360px layout | [Accessibility](../web/e2e/accessibility.spec.ts) |
