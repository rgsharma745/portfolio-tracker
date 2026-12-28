# Dividends, PF and PPF

Use a summary row to open the payments or contributions behind it. The portfolio picker applies throughout. Financial years run from April through March.

| Start here | Select | What opens |
| --- | --- | --- |
| Dividends → By year | Financial year | By stock for that year |
| Dividends → By stock | Stock | Entries for that symbol and market within the selected period |
| PF → Companies | Company | Passbook for that company and portfolio across all years |
| PPF → Yearly balances | Financial year | Passbook for that year, keeping the account selection |

On desktop, click a row or use the named button in its first column with the keyboard. On a phone, tap the card. In Entries or Passbook, select a record or its pencil to edit it. Deletion requires confirmation.

## Sorting, filters and layout

- **Desktop** — Open **Filter** or the current sort above the table. You can also select a column heading to sort and select it again to reverse the order. Headers and totals stay visible while long tables scroll.
- **All screens** — Choose a category on the left and an option on the right. Select **↑ Ascending** or **↓ Descending** beside the selected sort to reverse it. The chips under the title show filters and any change from the default sort. Select × to reset one choice. **Apply** updates the list. Closing the popup discards pending changes. Each tab keeps its own sort order.
- **Search** — A filter with six or more choices, counting **All**, opens with a search box. Type any part of a label, in any letter case. Reopening the filter starts a fresh search. With five or fewer choices, select directly from the list.
- **Reset** — **Clear All** resets filters and sorting immediately and closes the popup. Your portfolio stays selected. Table totals reflect the visible records.

All tables use the same alignment as Stocks and Mutual Funds. Text, names and dates align left. Amounts, quantities, counts and percentages align right. Column headings, secondary figures and totals follow their column. Single-line rows share the same height and first-column inset. Long names and PPF warnings can wrap. Date columns stay compact. Open Filter to review or remove the applied choices. See [table and toolbar controls](TABLE_CHANGES.md) for the controls on each page and desktop panel sizing.

## Dividends

The summary starts with **All time**, followed by the current and previous financial years. Desktop shows all three amounts in one row. On smaller screens, the years sit side by side below All time. For payment counts, open **By year**.

Choose **⋯ › Add dividend** or **⋯ › Import CSV** ([file layouts](DATA_ENTRY.md#import-dividends)) in the list toolbar in any view. **By year** starts with the latest financial year and shows India and US amounts, total receipts and payment counts. **By stock** starts with the largest rupee receipts. **Entries** starts with the latest payment and shows portfolio tags when multiple portfolios are in scope.

Open **Filter** for **Stock**, **Market** and **Financial year**. The year filters payments before the app groups them by stock. Market has its own column. Each symbol appears once in the stock filter, without a market suffix.

For example, if SMPL has payments in India and the US, selecting SMPL with **All markets** includes both. Opening the India row shows just its Indian payments. Changing markets removes an incompatible stock selection. Returning to **By stock** or **By year** clears the symbol. **Clear All** restores all stocks, markets and years.

## PF

**PF balance** includes employee contributions, employer contributions and interest. The summary shows **Pension (EPS)** separately and excludes it from the balance.

Choose **⋯ › Add company** in the list toolbar. **Companies** lists active employers first by default. Sort by **Tenure** to compare time worked. It counts completed years and months from the start date to today or the exit date, whichever comes first. On phones, the start and exit dates sit below the balance, pension, last wage and tenure.

Open **⋯** on a company row or phone card for **Add wage**, **Add interest** or **Edit company**. Exited companies retain their passbook and offer only **Edit company**. Select the company name to open its passbook.

In **Passbook**, filter by **Company** or the financial year of the **Credited** date. The wage month can differ from the credit month. Companies with the same name in different portfolios are separate choices. The most recent credits appear first by default. Employee, employer and pension amounts have separate columns. Returning to **Companies** clears the company and year filters.

## PPF

**PPF balance** combines investments and credited interest. The summary shows the amount invested this financial year. For a single account, a note appears when deposits reach the limit. For multiple accounts, the note shows how many accounts are included. **Yearly balances** flags deposits over ₹1.5 lakh and completed financial years below ₹500 per account.

Open **⋯** in the list toolbar for **Add investment**, **Add interest** or **Add account**. The **Account** filter affects the summary cards and both tabs. Open **Filter › Account** above either list.

**Yearly balances** starts with the latest year. Sorting leaves each year's closing balance unchanged. **Passbook** starts with the latest entry. Select **Filter › Financial year**. Returning to **Yearly balances** clears only the year. **Clear All** also resets the account.

## Implementation and regression checks

- The shared [DataTable](../web/src/app/shared/ui/data-table.ts) sets alignment and sort indicators. Numeric custom columns use `alignEnd: true`. [Report styles](../web/src/app/shared/ui/_report.scss) handle spacing, cards and tab controls. Keep the shared column alignment when adding a report.
- [ListFilters](../web/src/app/shared/ui/list-filters.ts) handles choices, search and staged changes in the [shared popup](UI_SPEC.md#shared-sorting-and-filtering). It shares the current sort with the table.
- [Dividend tests](../web/e2e/dividends.spec.ts) compare row height and alignment against Stocks and Mutual Funds and check symbols shared across markets. The stock-card test uses a test ID prefix matcher to avoid the invalid CSS selector previously generated by Tailwind.
- [Passbook tests](../web/e2e/passbook-filters.spec.ts) check the five-to-six choice threshold, resets, navigation and wrapped PF company names. [PF](../web/e2e/pf.spec.ts), [PPF](../web/e2e/ppf.spec.ts) and [accessibility](../web/e2e/accessibility.spec.ts) tests cover record actions and keyboard access in the supported layouts.

See the [UI specification](UI_SPEC.md#dividends-pf-and-ppf-report-controls) for field details and the [data entry guide](DATA_ENTRY.md) for recording transactions.
