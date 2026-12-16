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

- **Desktop** — Select a column heading to sort. Select it again to reverse the order. The filter icon beside a heading opens its choices. Headers and totals stay visible while long tables scroll.
- **Phones** — Tap **Filter** or the current sort above the cards. Choose a category on the left and an option on the right. Tap **↑ Ascending** or **↓ Descending** beside the selected sort to reverse it. The chips under the title show your filters and any change from the default sort. Tap × on a chip to reset just that choice. **Apply** updates the list. Close the sheet to discard changes. Each tab keeps its own sort order. The plus button beside the tabs opens the page's creation action or menu.
- **Search** — A filter with six or more choices, counting **All**, opens with a search box. Type any part of a label, in any letter case. Reopening the filter starts a fresh search. With five or fewer choices, select directly from the list.
- **Reset** — On desktop, remove an active filter with × or use **Clear filters** to keep your sort order. On phones, tap **Clear All** to reset filters and sorting immediately and close the sheet. Your portfolio stays selected. The table totals reflect the visible records.

All tables use the same alignment as Stocks and Mutual Funds. Text, names and dates align left. Amounts, quantities, counts and percentages align right. Column headings, secondary figures and totals follow their column. Single-line rows share the same height and first-column inset. Long names and PPF warnings can wrap. Date columns stay compact because active filters appear above the table.

## Dividends

**Add dividend** is beside the tabs and available in every view. **By year** starts with the latest financial year and shows India and US amounts, total receipts and payment counts. **By stock** starts with the largest rupee receipts. **Entries** starts with the latest payment and shows portfolio tags when multiple portfolios are in scope.

Use **Symbol**, **Market** and the financial-year filter on **Last received** or **Date received**. The year filters payments before the app groups them by stock. Market has its own column. Each symbol appears once in the stock filter, without a market suffix.

For example, if SMPL has payments in India and the US, selecting SMPL with **All markets** includes both. Opening the India row shows just its Indian payments. Changing markets removes an incompatible stock selection. Returning to **By stock** or **By year** clears the symbol. **Clear filters** restores all stocks, markets and years.

## PF

**Add company** sits beside the tabs. **Companies** lists active employers first by default. Company names line up with the header even when they wrap. Edit stays in the same position on active and exited rows. Only active companies offer **Add wage** and **Add interest**. Exited companies retain their history.

In **Passbook**, filter by **Company** or the financial year of the **Credited** date. The wage month can differ from the credit month. Companies with the same name in different portfolios are separate choices. The most recent credits appear first by default. Employee, employer and pension amounts have separate columns. Returning to **Companies** clears the company and year filters.

## PPF

**Add account**, **Add interest** and **Add investment** sit beside the tabs. On phones, open the plus menu to choose one. The **Account** filter affects the summary cards and both tabs. Find it beside the note on **Yearly balances**, in the **Account** heading on **Passbook**, or above the cards on phones.

**Yearly balances** starts with the latest year. Sorting leaves each year's closing balance unchanged. **Passbook** starts with the latest entry. Filter by financial year from **Date**. Returning to **Yearly balances** clears only the year. **Clear filters** also resets the account.

## Implementation and regression checks

- The shared [DataTable](../web/src/app/shared/ui/data-table.ts) sets alignment and sort indicators. Numeric custom columns use `alignEnd: true`. [Report styles](../web/src/app/shared/ui/_report.scss) handle spacing, cards and tab controls. Keep the shared column alignment when adding a report.
- [ColumnFilter](../web/src/app/shared/ui/column-filter.ts) handles choices and search. [MobileFilters](../web/src/app/shared/ui/mobile-filters.ts) shares the current sort with the table and stages changes in the [mobile sheet](UI_SPEC.md#mobile-sorting-and-filtering).
- [Dividend tests](../web/e2e/dividends.spec.ts) compare row height and alignment against Stocks and Mutual Funds and check symbols shared across markets. The stock-card test uses a test ID prefix matcher to avoid the invalid CSS selector previously generated by Tailwind.
- [Passbook tests](../web/e2e/passbook-filters.spec.ts) check the five-to-six choice threshold, resets, navigation and wrapped PF company names. [PF](../web/e2e/pf.spec.ts), [PPF](../web/e2e/ppf.spec.ts) and [accessibility](../web/e2e/accessibility.spec.ts) tests cover record actions and keyboard access in the supported layouts.

See the [UI specification](UI_SPEC.md#dividends-pf-and-ppf-report-controls) for field details and the [data entry guide](DATA_ENTRY.md) for recording transactions.
