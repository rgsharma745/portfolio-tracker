# UI specification (responsive: desktop and mobile)

## Principles

- Mobile first, designed at 390x844, scaled up to 1440x900 and beyond.
- Numbers are the hero: large, tabular figures (`font-variant-numeric: tabular-nums`), INR in `en-IN` grouping (₹56,74,412), gains green with `+`, losses red with `-`.
- Calm and dense on desktop, airy and thumb-friendly on mobile.
- Light and dark themes, both AA contrast (checked by axe-core in `e2e/accessibility.spec.ts`). Light muted text is `#646b78` and gain green `#077a4a` so they pass on white and the grey bands; unselected select-button segments use surface 600. Dialogs return focus to the control that opened them.

## Breakpoints and layout

| Viewport            | Navigation                                                                                                                                                              | Holdings display                                   | Dialogs           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ----------------- |
| < 768px (mobile)    | Bottom tab bar: Home, Funds, IN Stocks, US Stocks, More (a sheet with Cards, grouped links, Sign out)                                                                   | Card list (one card per holding)                   | Full-screen sheet |
| 768-1023px (tablet) | Left rail (icons)                                                                                                                                                       | Table with sticky first column                     | Centered dialog   |
| >= 1024px (desktop) | Left sidebar with Overview and labeled groups for Investments, Savings & retirement, and Manage. A toggle switches to an icon rail and remembers the desktop preference | Full Optimus UI table: sort, filter, totals footer | Centered dialog   |

- On desktop, the full-width sticky top bar contains the logo, sidebar toggle, page title, portfolio picker and utility actions. The sidebar is inset 16px below it, and the first card on every page starts on the same line. Content fills the width beside the navigation. The top bar and content use the same gutters: 16px on mobile, 24px on tablet and 32px on desktop.
- The current page uses the selected accent as an edge marker in the sidebar and bottom navigation, or an accent border in the More sheet. On phones, a page reached through More also marks **More** in the bottom bar. Focus indicators remain visible on keyboard navigation.
- Respect safe-area insets (`env(safe-area-inset-*)`) for the bottom bar and top bar. The phone header adds 12px of spacing and up to 24px of extra clearance when a top safe-area inset is present.
- The phone bottom bar hides while the on-screen keyboard reduces the visual viewport and returns when the viewport recovers.
- Tables scroll horizontally and vertically inside their own containers, with the header and totals pinned while rows scroll. On desktop, holdings and report panels follow the visible rows up to the available viewport height. Leave 16px between the table frame and the bottom of its panel. Their height adjusts when the window or the controls above the table change size. A table with fewer than six rows never shrinks; a longer one keeps a scroll box of at least 20rem, and the page scrolls instead when the panels above leave less room. NPS, whose account cards alone can fill the window, gives its tabs the full window height, so after scrolling past the accounts the table fills the screen with its header pinned.
- Touch targets at least 44x44px on mobile.

## Shared components

- `StatCard` (label, value, optional delta with color and sign, and an optional delta label shown before it, e.g. `1 Day Change: +₹144`). The card fills its grid cell, so every card in a row has the same height whatever its notes or delta.
- Group the top figures in one `holdings-summary` panel with borderless cells, as on Mutual Funds and Stocks. Dividends keeps the two financial years side by side on phones. PF and NPS give the primary figure the first row above two pairs. ESPP has seven figures: the primary figure above three pairs on phones, rows of four from 1024px, and one row from 1280px with each column sized to its figure. RSU/ESOP uses the six-figure layout from US Stocks, or the five-figure layout when the selection has no options or purchase cost, and keeps share quantities in their own panel. All these pages use compact INR amounts on phones.
- A page can emphasize its main balance with a larger figure. In mobile ledger cards, a hairline separates the title and figure from dates, breakdowns, and other details.
- **Value colour:** green and red mean a gain or a loss, so only P&L and 1 Day Change use them. Current value stays in the normal text colour in fund and stock tables and phone cards.
- **Day change wording:** headings, table columns and sort options say "1 Day Change"; inline it reads `1 Day Change: +₹144`, with only the amount in the P&L colour and the signed amount kept together. Overview mobile breakdown cards use a compact 1D line. The Stocks CSV export keeps its `Today` column name so anything reading the file still finds it.
- `AllocationBar` (one whole split into parts: segmented bar with no labels inside, plus a legend with every part's amount and share). Colours follow the `--app-series-*` order. Shares are not printed in the bar because small parts are too narrow for one and a bar showing only some of them reads as inconsistent.
- `MoneyText` (INR/USD, optional compact mode on mobile for lakhs/crores, e.g. ₹56.7L; full value on tap or on desktop)
- `PinInput` (`app-pin-input`, `shared/ui/pin-input.ts`): a masked PIN as one box per digit, with the next box outlined and all boxes red on an error. It is one text field stretched over the boxes, so a single label, paste and backspace work normally. Clicking a partial PIN continues it; clicking a full one selects it to retype. Optimus UI InputOtp is not used because its per-digit fields cannot be labelled.
- `HoldingCard` (mobile list item: name, current value, P&L and %, 1 day change, tap to open details/edit). On phones, ⋯ › Show compact rows switches Mutual funds and both stock lists to short rows with only the name, value, P&L % and 1 Day Change; Show detailed cards switches back. The device remembers the choice, and detailed cards are the default. A small second line under the title carries the fund's plan or the company name
- **Skip to main content** appears on keyboard focus and moves focus past repeated navigation and toolbar controls.
- In shared tables, keep numbers end-aligned and text start-aligned. Give the first text column after a numeric column 26px of leading padding in the header, body and totals so the two values stay visually separate.
- `DataTable` wrapper around Optimus UI Table with a responsive switch (table on >= 768px, card list below). Sorting is owned by the page (header sort buttons and the shared sort popup share one state); Optimus UI's own sorting is not used. Pages may opt into clickable rows with `rowClickable`; the wrapper handles row clicks, and a native button inside the row handles Enter and Space with a visible focus ring. Desktop scroll areas have an accessible name and a keyboard tab stop. Column headers declare their scope, and only the active sort column exposes its direction.
- Mark mandatory fields with one asterisk after the label. Set the control’s native or Optimus UI required state so assistive technology receives the same information and shared styles draw the marker. Keep optional labels unmarked. Where either of two values is sufficient, explain the choice in the field help.
- Choose a portfolio when adding an entry. In edit dialogs, keep the original portfolio visible and disabled wherever a portfolio selector is present. An edit cannot transfer the entry between portfolios.
- **Portfolio switcher:** All, then one entry per active portfolio, with the selection saved in Settings. The header button shows the current portfolio. It opens a scrollable list anchored to the button at every width. On phones the header uses a dark shade of the chosen accent behind the app name and utility buttons. The next row has the page title on the left and the portfolio picker on the right. Long titles wrap and long portfolio names shorten with an ellipsis on the button. The colour extends behind the first card. On wider screens the title sits in a surface topbar beside the portfolio and utility controls. The picker marks the current option and closes on selection or dismissal. Selection and dismissal return focus to the portfolio button without scrolling the page. Portfolio rows have a minimum 44px touch target and wrap long names. First-run setup and accounts with no active portfolios omit the chooser; an inactive or deleted saved portfolio falls back to All.
- The app header shows the page title, portfolio picker, and utility controls. Its Updated time reflects the last data refresh. Savings rows show the timestamp of the individual account save.
- Optimus UI Select controls use a minimum 44px touch target below 768px. Their label and dropdown icon remain vertically centred in filters and dialogs. Select and AutoComplete lists follow the control width. Long options wrap, including names without spaces. Closed selects shorten long labels with an ellipsis unless a locked field needs to show the full value.
- On phones and devices with a coarse primary pointer, double taps do not zoom the page. Scrolling and pinch-to-zoom stay available.
- Text entry fields use at least 16px below 768px or when touch is the primary input, including in landscape. This prevents iOS Safari zooming on focus while keeping pinch-to-zoom available.
- States: skeleton loading, empty state with a call to action, error state with retry. The error state says "Check your connection" only when the request got no answer; when the server answered with an error it says the server had a problem
- Links inside running text (for example the "no price yet" note on Overview) are underlined, never shown by colour alone (WCAG 1.4.1)
- Privacy toggle in the top bar: masks all money with •••• (eye button; remembered on this device). Percentages, units and names stay visible; the chart hides its money axis; CSV export keeps real values. Amounts typed into an edit form are not masked

- Successful adds, edits, and deletes show a brief dismissible Optimus UI toast. A one-tap change that saves without a form, such as Mark paid, adds **Undo** to its toast. That toast stays for 10 seconds and waits while it has the mouse or keyboard focus. Only offer Undo for a change that can also be reversed elsewhere. Validation and operation errors appear inline. Import counts and skipped items remain available inline after processing.
- RSU/ESOP and ESPP use the shared filter popup and Optimus UI dropdowns in editors. Grant and acquisition lot controls stay within their column. Long options wrap in the open list, and locked grant names wrap in place.
- SIP & Redemptions, RSU/ESOP, ESPP, Dividends, PF, PPF, and NPS use the same scrollable detail tabs and card spacing. Keep Filter, current sort and the actions menu together in that order. The desktop SIP table uses the available viewport height to keep its header and totals visible while rows scroll.
- Keep the tab underline within the tab group on SIP & Redemptions, Dividends, PF, PPF, NPS, RSU/ESOP and ESPP. Leave 24px between tabs and adjacent controls, or 16px when the controls wrap below them. Equity controls stay in the active panel. Use a single rounded hairline around each table and separate cards on phones. Inset desktop tables 16px from the panel edges, including Stocks and Mutual Funds. Short tables end at the last row or totals, including after filtering.
- Stock CSV imports support selecting or dropping one file. The picker reads it locally, then the existing preview and confirmation flow controls the write. Validation stays inline; the import result is a success toast, like other saves.

### Shared actions

Use one `app-action-menu` at the right of each applicable toolbar on phones and desktop. Its ⋯ button has a section-specific accessible name and a minimum 44px target. Opening the popover focuses the first enabled command. Selecting a command closes it. Keep first-entry shortcuts, filters, navigation, form controls and actions on individual records directly accessible. Omit the menu on read-only reports without commands.

- Dividends, PF, PPF and NPS share a menu across the tabs of each page.
- Savings puts the menu beside the account sort control. Fixed deposits puts it beside the list heading. Cards groups Add card and Create bills beside the month selector. Create bills appears only for months with missing bills.
- RSU/ESOP, ESPP and the US stock ledger offer commands for the active view. Existing prerequisites still determine which commands are available.
- Settings shows **Export all data (JSON)** as a button in the Export section, since it is the only action there.

### Holdings actions

Stocks and Mutual Funds share a three-dot **Holdings actions** button after the sort control. The compact icon has a 44px touch target. The popover lists **Add fund** and **Export CSV** for funds, **Add stock**, **Import CSV** and **Export CSV** for Indian stocks, and **Export CSV** for US holdings. Export uses the visible rows. Escape returns focus to the trigger. First-time setup keeps direct Add and applicable Import buttons so the first holding can be created without a list.

### Shared sorting and filtering

Use `app-list-filters` on every supported list. Keep **Filter** and the current sort inside one outlined group, followed by the ⋯ menu when available. On wide screens align the group to the right of search or tabs. If space is limited, move the entire group below. On phones it fills the row with 44px minimum targets. Equity commands belong to the active tab and stay together inside its panel. Show the active filter count and sort direction. Omit row counts from the bar. Show only controls that apply to the view. Below 768px the dialog opens as a bottom sheet. At 768px and above it opens in the center of the screen. Desktop column headings also sort the list and update the same sort state.

- Choose **Filter** or the current sort to open the popup. Choose a category on the left and one option on the right. Under **Sort By**, tap the accent-coloured **↑ Ascending** or **↓ Descending** button beside the selected field to reverse the order. Filters with more than five choices including All have a case-insensitive search field.
- Under the sheet title, show removable chips for the non-default sort followed by the selected filters. Chips wrap and scroll within the sheet. Removing a sort chip restores that view’s default field and direction. Removing a filter resets that category and keeps other compatible choices. Reopening shows the applied selections.
- **Apply** saves the draft. **Clear All** immediately restores the current list’s default filters and sort, then closes the sheet. Close, Escape or tapping outside discards the draft. The portfolio picker, text search, active tab and market navigation stay independent.
- Keep the two columns independently scrollable with actions above the phone safe area. The sheet leaves the list visible behind it for context. Record editing still uses full-screen dialogs.
- Stocks and Mutual Funds offer Returns and sorting. Funds also offer Positions. Dividends, PF and PPF use the report filters below. NPS combines Account with the current tab's controls. RSU/ESOP offers Company, Grant type and Grant. ESPP offers Company and applicable Wallet and Offering choices. Schedule FA offers Type. Monthly SIP & Redemptions offers Year type and Year.
- Only show choices compatible with the draft. For example, changing Market or Financial year updates the dividend Stock choices before Apply. Changing Company or Grant type removes an incompatible grant.

## Pages

### Login

Email magic link (and Google if enabled). Single centered card. No sign-up link. The email code uses PinInput with visible digits and one-time-code autofill. It starts with eight boxes and expands for longer codes. Submit with the button or Enter for any supported length (6 to 10 digits).

### Overview

- Respects the portfolio switcher; default is the **family total (All)**.
- **Net worth** leads with signed assets less all outstanding card dues. A smaller 1 Day Change line shows signed INR movement. Card dues are not shown on this page. **Daily contributors** defaults to **Asset types**. Diverging bars rank mutual funds, Indian stocks, US stocks, NPS and eligible RSU/ESOP and ESPP shares by absolute rupee impact. Show all contributing asset types. Holdings separates employee plans from regular stock positions. A note flags unavailable employee comparisons. Holdings combines matching securities in scope, showing the first five with an option to expand. Dates reflect available quotes, which can differ across markets.
- On phones, Asset types and Holdings share a full-width row under the movement heading. The five ranges share a full-width row below the asset picker. History and allocation stay open below movement, side by side on desktop. Net worth defaults to 6M. Each phone switch fills the available width with equal options in one row and 44px minimum targets. The amount and percentage sit above a left-aligned caption such as “Balance change · 6M · through 17 Dec 2026”. History always displays the chart without a view switch. The emerald line has a shaded fill, a marked endpoint and date/value tooltips. The asset picker lists Indian Stocks, US Stocks and All Stocks; Indian Stocks includes the older days, which hold both markets, and US Stocks starts with migrations `0046` and `0047`. Show a history hint until two points exist. A failed load offers recovery through Refresh. Mutual Funds, Indian Stocks, US Stocks and ESPP add a dashed blue Invested line from the first day it was recorded, with a Value / Invested key at the right edge, level with the balance change, and both amounts in the tooltip. The asset and range controls (1M, 3M, 6M, 1Y, All) change history alone. Balance change compares the first and last snapshots including contributions and withdrawals. Percent change requires a positive starting balance.
- The allocation ring uses four groups to keep selection easy. Funds & stocks includes both markets and mutual funds. Employee equity covers grants and delivered and pending ESPP shares. Retirement covers PF, PPF and NPS. Cash & deposits covers savings, fixed deposits and both wallets. Only positive assets contribute to shares. Select a segment or its keyboard-accessible legend button to filter the linked breakdown. Select again to clear. Shares always use the full positive asset total. Card dues appear on Credit cards only.
- Portfolio breakdown defaults to descending current value. Assets at ₹0 are named in one line below the table instead of taking a row each; when every asset is ₹0, all rows show. Desktop columns show asset, category, current value, 1 Day Change and share with a proportional bar. Open the feature using the row or its keyboard button. Phone cards link to the same destinations, including the US wallet. Hide amounts masks money across the dashboard. By portfolio remains collapsible.
- Summary table with one row per portfolio plus a family total row (Holdings, Invested, Current, P&L, 1 Day Change). Current value has a subtle column emphasis; P&L groups its amount and percentage; the family total has a stronger divider. On mobile, each portfolio becomes a card with Current in the header and a labelled two-column grid for Holdings, Invested, P&L and 1 Day Change.

### Mutual Funds

- Holdings and Allocation are tabs of one card (`.holdings-tabs`, shared with US stocks), with the open tab in the address (`?view=allocation`). The Holdings toolbar stays inside its own panel.
- Allocation leads with an `AllocationBar` in a fixed group order. From 768px its legend runs along a line (`inlineLegend`), leaving the height to the table. The table lists each group, shaded and semibold, with its categories indented below, largest first. Headers do not sort, because sorting would separate categories from their group. Details lists a category's funds with value and share of the total. Phones show the same rows as edge-to-edge cards.
- Sync from CAMS sits in Holdings actions and on the empty page, as Sync from Kite does for Indian stocks. CAMS replies by email minutes later, so progress shows in a card below the summary instead of keeping a dialog open: icon, state, the next step, and one action (Review import, Check again or Sync again). The card shows only while the portfolio the statement is for is selected (or is the only one), never for All; starting a sync for another portfolio says which one to select. The dialog's Run on field (GitHub Actions or My server) belongs to the request, so it is not in Settings; a sync the server has not picked up has its own card text. Investors are named only when a portfolio has several cards. A failure can be dismissed. On phones, every import preview card (mutual funds, Indian stocks, US stock ledger) shows one line per value with labels on the left and values on the right, and the CAMS summary box uses the same lines. The review dialog reuses the stock import preview styles; its portfolio is fixed because matching depends on it, and on phones its list takes half the screen height because statements are long.
- The portfolio switcher scopes the list. All portfolios shows each position separately, with a Portfolio column on desktop and a portfolio tag to the right of the fund name on phones.
- Search and Holdings actions lead the holdings panel. Under Filter, Returns offers All, Gainers and Losers. Positions offers Open positions and Include closed positions.
- The summary shows Current value, Total P&L (amount and percentage), Invested, 1 Day Change (amount and percentage), Live XIRR ("Open funds only") and XIRR ("Including closed funds"). Stocks shows the same 1 Day Change percentage.
- The plan ("Direct · Growth") sits on a small line under the fund name when the name says Direct or Regular. The full name stays the button's accessible name, and search, sorting and the CSV use it. The NAV date sits under the NAV, and on Stocks the price date sits under the latest price and the company name under the symbol. Both tables fit at 1440px without sideways scrolling.
- Desktop columns separate fund name, value, invested, P&L amount, P&L percentage, daily amount, daily percentage, XIRR, units, NAV with its date, and portfolio.
- Mobile stock and fund cards show the holding name, a labeled Current value and Invested panel, position details, and a P&L and 1 Day Change footer. The daily amount and percentage stay together. Cards place stock average price and fund NAV and XIRR on the right. Tapping a fund card opens its folio details.
- Click or tap the exclamation icon beside a holding name for details about a missing quote or one older than four days. This applies to stock prices and fund NAVs.
- **Unsaved changes:** closing an edit or import dialog (Cancel, ×, Escape or phone Back) closes it at once when nothing changed. Otherwise the footer asks "Discard your changes?" with **Keep editing** (focused) and **Discard**. Escape or Back while it asks returns to the form. A change means a field differs from when the dialog opened. Pass `[dirty]` to `app-edit-dialog`; `DialogForm.dirty` provides it for ordinary forms. The Kite and CAMS sync dialogs do not ask: nothing is typed in them and the data can be fetched again. The Sort & Filter sheet keeps its own rule and drops an unapplied draft.
- **Back closes what is open:** browser or phone Back closes the open dialog or sheet and stays on the page; the next Back leaves it. Any new dialog or sheet that is not an `app-edit-dialog` must call `closeOnBack` (`shared/ui/close-on-back.ts`).
- Add and edit forms associate validation messages with their fields. A failed save moves focus to the first invalid field. Edit dialogs use Optimus UI’s `pAutoFocus` on the form in the dialog content template to focus the first available control on each opening. The dialog’s delayed `focusOnShow` is disabled so it cannot move focus away from a validation error.
- The header shows Live XIRR for open positions and XIRR for open and closed positions. XIRR sorting uses the displayed return for each scheme within its folio and keeps unavailable returns last. The list defaults to open positions. Include closed positions reveals zero-unit holdings. Folio XIRR has its own desktop column and appears on the right side of the fund card when available. Opening a fund shows a dialog with its folio number, folio XIRR and read-only imported transactions, newest first: date, transaction, Buy/Sell, amount, units and NAV in a table on desktop and two-line rows on phones. More than 10 transactions are split into pages of 10; the pager stays in the dialog footer with the range shown ("11–20 of 84"), page numbers from 768px, and first, previous, next and last buttons at every width. Changing page returns the list to its top, and another fund opens on its first page. Open positions show absolute P&L. Closed positions show total invested and total redeemed from their imported Buy and Sell rows, including switch-ins and switch-outs respectively. Manual-only holdings show no folio XIRR.
- Below those figures, an open fund with imported transactions shows Long Term Units, Long Term Profit/Loss, Short Term Units and Short Term Profit/Loss for the units still held, with the estimated LTCG and STCG tax beside them. From 768px each term is one row of three; on phones there are two columns, with both taxes in the last row. Short-term tax taxed as income uses the portfolio's tax slab from Settings, and reads “Slab rate” when none is set. A note says what the estimate leaves out. A note gives the number of units that could not be split and why, or says that the imported purchases cost a different amount from Invested. When no unit can be split the figures show “—”. Rules: [DATA_MODEL.md](DATA_MODEL.md#long-term-and-short-term-units).
- Add / edit / delete holding (units, invested, folio) with validation (positive numbers). Delete requires confirmation.
- Export CSV.

### SIP & Redemptions

- Open from Investments on desktop or More on phones. The global portfolio switcher scopes the report.
- Monthly opens on the current financial year. Choose Financial year for April to March or Calendar year for January to December, then select a year. Each mode remembers its selected year while the page is open. Future months are omitted and the subtotal covers the selected year. The Calendar year and Financial year summary tabs show years with recorded activity, newest first.
- All periods show SIP invested, Redeemed, Switched out and separate realized P&L for the two exit types in INR. Desktop shows proceeds first, followed by the two P&L columns. On phones, the two P&L figures sit in a separate footer on each period, subtotal or folio card with exit activity.
- Open a period to see fund-and-folio rows and subtotals. All portfolios groups rows by portfolio. With one portfolio selected, the breakdown opens directly. Desktop amount columns align across groups. Expand Cost breakdown in a folio row to see proceeds, matched cost and realized P&L by exit type.
- The breakdown scrolls in one pane, including when scrolling over its tables. Close stays visible in the header and receives focus when the dialog opens. The pane supports keyboard scrolling, and closing returns focus to the period that opened it.
- A source note identifies imported CAMS transactions. Missing amounts and unmatched reversals are flagged in the affected view and breakdown. SIP invested includes both regular purchases and SIP instalments. Confirmed same-day cancellations of either purchase type contribute zero.

### Stocks

- Indian stocks (`/stocks/india`) and US stocks (`/stocks/us`) are separate pages with their own navigation entries. Old `/stocks` and `/stocks?market=US[&view=…]` links redirect.
- Import CSV is available in Holdings actions on Indian stocks and directly on its empty page. The dialog validates the file and previews new and matching holdings in a desktop table or mobile cards. Rows start ticked; a holding already in the portfolio reads Already held and is updated while ticked. At least one row must stay ticked. Missing holdings in the selected portfolio each offer Keep (the default) and Delete before saving. A successful import shows its result (holdings imported, and any deleted) in the shared success toast.
- US stocks shows values in USD with an INR equivalent; the **$ | ₹** switch (named USD and INR for screen readers) at the right end of the tab row switches the summary and holdings to INR. It uses the same `.segment-switch` style as Wallet's Movements | Dividends and stays in place on every tab; the symbols keep the tab row on one line on phones. The summary panel stays above the Holdings, Wallet and Trades tabs.
- Indian stocks shows the last Kite sync under Invested as a rounded chip (`app-synced-chip`, also used for the last CAMS import on Mutual funds: sync icon, `--app-bg-soft` fill, hairline border, support size): "Today"/"Yesterday"/"2 Dec" (year added when not the current one) and the time, the full date as its tooltip, and a screen-reader-only "Synced from Kite". It shows when one portfolio is selected and a Kite sync into it is stored. It is hidden for All.
- The summary groups the current value, invested amount, P&L, and 1 Day Change. Search leads the holdings panel, and Indian stocks offers Add stock through Holdings actions. Use Filter › Returns for All, Gainers and Losers. Export CSV is available at every width. Desktop Indian holding rows open the editor and the pencil provides keyboard access.
- Add / edit / delete holding (symbol, quantity, invested or avg price).
- Desktop columns separate symbol, position size, prices and price date, portfolio, value, invested, and amounts and percentages for returns. USD holdings have a separate INR-equivalent value column. Mobile cards use the same balance panel and returns footer as funds. In All portfolios, Stocks shows the Portfolio column on desktop and a heading tag on mobile.

- Dividend, Indian stock (CSV and Kite) and US stock imports share the portfolio picker, file picker, wide dialog, and responsive preview styling. Rows keep the order of the file. Each row has a tick box (`app-import-check`): a pinned first column on desktop, before the title on phone cards. Ticked rows are imported. With two or more rows, text buttons beside the section title (`app-quick-select`) set every tick: Select all, New, Saved / Held (only those rows), and Clear all; a group shows only when the file has both kinds. Missing from CSV has Keep all and Delete all in the same place. A line under the section title counts the ticked rows (US imports show it in the Preview summary instead). A last Status column (beside the title on cards) reads New, or Already saved / Already held. The CAMS review has no tick boxes because a statement applies as a whole. Stock ledger tables share the Holdings panel layout, right-aligned figures, and pencil actions on desktop, with tappable cards on phones.
- US has Holdings, Wallet, and Trades tabs in one card below the summary, the same tab pattern as PF and Dividends; each panel keeps its own toolbar, and the lists inside drop their own card frame. The open tab is kept in the address (`?view=wallet`, `?view=trades`), so a reload or a link opens it. Open a holding with the same pencil action as Indian stocks. The editor records dated share-count overrides and lists them for editing or deletion. Wallet and Trades support manual editing and a CSV preview. After Preview, rows already recorded read Already saved and are unticked. Changing a tick needs another Preview. Wallet has Movements and Dividends views, chosen with a switch drawn like the Filter | Sort group (white, hairline border, the chosen view tinted like the active tab). The cash balance is the summary's Wallet balance and is not repeated inside the tab. Wallet movements, dividend credits and trades each have the shared Filter and Sort controls in their action row: financial year, plus type (deposit or withdrawal), stock, or side (buy or sell) as they apply; any column sorts (default newest first), the totals row adds up the filtered rows, and switching Movements and Dividends starts each list unfiltered. Dividend CSVs preview gross, tax and net USD amounts and add the reported net credit to the wallet balance. Portfolios with manually entered US holdings show an explicit fresh-start action.
- The wallet's dividend import preview shows Gross, Tax withheld, Net and, when the file has it, ₹ per $. New rows for a stock and date already recorded read Same date saved, with a note while any is ticked. The Name column shows only when a saved credit has a name.
- After Preview, a US ledger import sums up the change under the table: how many entries will be imported and left out, and the wallet cash after it. Trades also list the shares held, by symbol, to 6 decimals without trailing zeros.
- Imported dividend credits have an optional USD/INR rate in the existing Wallet edit dialog. In US Holdings, the ₹ (INR) view uses recorded deposit and dividend rates weighted by USD credited within each portfolio for cost. Market values use the latest USD/INR quote. Notes explain missing dividend rates and estimates for portfolios without recorded funding rates.
- US Holdings separates invested principal and the remaining buy commission in the summary, table, mobile cards, and CSV export. P&L uses the combined cost.
- US Holdings shows total wallet deposits at their original amounts and available wallet cash at the latest USD/INR quote when shown in INR. Wallet movements and dividends show totals in a pinned desktop footer and a labeled mobile summary.
- Overview shows US holdings and US wallet cash separately, with links to their Stocks views.

### Dividends, PF and PPF report controls

See the [report guide](REPORTS.md) for navigation, filter examples and regression checks.

- Across all tables, text, names and dates align left. Numeric columns including counts, amounts, units and percentages align right. Headers, secondary figures and totals follow their column. PF keeps the Edit action in the same position for active and exited companies.
- The three pages share a tab header with creation actions, the holdings table layout, compact date columns, sticky headers and totals, and single-line row spacing. Long names and PPF limit warnings wrap when needed. Each tab has its own sort order. Desktop table headers also support sorting.
- Use the shared popup for filters and sorting. Select a desktop passbook row or its pencil to open the editor. On phones select the card.

### Dividends

- From 1024px, **All time**, the current financial year and the previous financial year share one row in that order. On phones and tablets, All time spans the first row with both years side by side below. Each figure shows only its label and amount.
- Choose **Dividend actions › Add dividend** in the list toolbar in any of the three views. **Import CSV** follows it in the menu and is the second button on the empty page.
- By stock and Entries each keep their own sort order. Filter by Stock, Market (India or US) and Financial year. The stock filter lists each symbol once without a market suffix. With All markets selected, a shared symbol includes payments from both markets. Opening a specific row selects its market for shared symbols. Market carries over between By stock and Entries and limits the stock choices and totals. Changing markets clears an incompatible stock selection. The year applies to every payment before grouping.
- By year (April to March): financial year, India, US (₹ as credited with the $ under it), Total, Entries, with a totals row; mobile cards (year and total, then India and US lines). The year is a button: it picks that year and opens By stock.
- By stock and Entries use the Stocks and Mutual Funds table layout with sortable desktop columns, pinned totals and mobile cards. Single-line rows match the height and left edge of Stocks and Mutual Funds. Market has its own sortable column. Portfolio tags stay beside the symbol in Entries. By stock shows the symbol, market, rupees received, USD, entry count and last payment date, with the largest rupee total first.
- Select a stock row or card to open Entries for that symbol and market within the selected year and portfolio scope. Choose All stocks or return to a summary tab to clear the stock filter.
- Entries shows symbol, market, portfolio in All mode, date received (newest first), rupees received and USD, plus After tax (₹) when an entry in scope has it. Desktop totals reflect the filtered entries. Select a row, card or pencil to edit. Deletion requires confirmation in the dialog.
- Dialog: Market (India / US), Portfolio, Symbol (upper-cased; suggests the market's stock holdings and past dividends), Date received (hint names the FY it counts for), Amount ($) for US, Amount (₹). For US a line under both amounts reads "Enter both amounts before US tax." While ₹ is empty it also offers "Use ₹X at today's rate". US also has optional After US tax ($ and ₹) and Exchange rate.
- Import dialog: the Indian stocks import layout (portfolio, file, preview table or phone cards) with **Download template** beside the help text (below it on phones). Each row reads New or Already saved once a portfolio is chosen. New rows start ticked and saved rows unticked, in file order. The save button gives the number of dividends to import. A Zerodha report adds a warning about ex-dates and TDS. An INDmoney report shows After tax (₹ with the $ under it) and ₹ per $ in the preview in place of Market, with a note that totals use the amounts before US tax and a count of zero-amount rows left out.
- Not on Overview: no card, allocation share or history line.

### Schedule FA

- Follows Dividends: a summary panel (closing balance on 31 December, dividends, sale proceeds), then one card with the tabs Holdings and To check (with its count). The issues are a tab, not a card above the table, so a long list cannot squeeze the table on desktop.
- The year picker is a pair of chevrons around the year, below the tabs on both. It opens on the last completed calendar year and goes on to the running one, where a line beside it gives the date of the latest prices. Blank closing balances there do not count as incomplete.
- With several portfolios in scope the page asks for one. Without foreign shares it says there is nothing to report yet.
- Holdings has one row per lot: symbol with its scheme and entity name, acquired date, initial, peak and closing values, dividends and proceeds. An unknown value is a dash and tags the row Incomplete. The peak total adds each lot's own peak, which can fall on different days, so it can exceed what the portfolio was ever worth at once. Phones use cards.
- Select a row, card or pencil for **Company details**. Defaults show as placeholders, so an empty field means the default is used. An employer's name is edited on its own page.
- To check tags each item Missing or Check, with a link to what fixes it.
- **Filter › Type** offers the types the portfolio has (Stocks, RSU, ESOP, ESPP) and is hidden with fewer than two. The table, totals and summary follow it. **To check** and the CSV do not: a partial file would under-report, so the action then reads **Download CSV (all types)**.
- **Schedule FA actions (⋯)**: Download CSV, Fetch prices and rates. A download with empty cells asks first.

### RSU/ESOP

- Add and edit dialogs use consistent heights for dropdowns, text inputs and date fields. Side-by-side controls line up even when a label wraps.
- Use the global portfolio switcher and company, grant type and grant filters. Balance cards cover current value, P&L, purchase cost, reported taxes and receipts. The quantity summary leads with shares held, then shares sold, shares used for tax, vested, pending and granted, so the figures add up from left to right. Options exercised appears only when the selection includes an ESOP.
- RSU/ESOP and ESPP treat details the same way. One or two key figures are columns (purchase dates on Offerings, running balance on Wallet, price on Companies). Longer lists stay closed behind a Details button. On desktop `DataTable`'s `appDetail` template opens them full width below the row in several columns, with short headings for related figures, and leaves out figures the row already shows. On phones the full list opens inside the card. Several rows can be open at once, and clicking the rest of the row still opens the editor.
- Never show an unrecorded amount as zero. Reported taxes paid shows a dash, or a partial total, with a note counting entries that gave up shares for tax without a tax amount. An amount entered as zero stays ₹0 and is noted as entered.
- The Grants table shows Granted, Vested, Pending and Held, because Current value covers held shares only. Status sits under the grant date. Phone cards show Held and keep the rest under Details.
- Tabs hold sortable tables on desktop and cards on mobile for Grants, Vesting, Exercises, Sales and Companies. Highlight upcoming and overdue vesting by tranche. When pending shares have no tranche, the same panel says how many and offers Add vesting date.
- Sale dialogs let the owner select lots and see available shares. Sale details show allocated basis, P&L, bank reconciliation and holding-period classification.

### ESPP

- The page summary shows delivered-share value, shares held, cost of shares held, unrealized P&L, realized P&L, wallet balance and total confirmed tax deducted. The cards follow portfolio and company selection across all wallets and offerings. Show the cost of shares held only when all prices and costs are available. Missing prices, exchange rates or INR cost bases are shown as partial or unavailable values.
- Tabs hold Offerings, Wallet, Purchases and ESPP-only Sales. When every offering name already contains its start and end dates, the list leaves out the separate Start and End dates; sorting by Start stays in the sort menu. The wallet shows dated activity, running balance and statement reconciliation. Purchase details show broker cost, wallet debit, funding FX and payroll amounts.
- New purchases default to Sell to cover and preview net shares. The filtered summary separates confirmed INR deductions from unconfirmed payroll estimates, counts missing amounts and totals shares sold for tax. Show original cash cost and cost of shares held separately. When shares remain after a tax sale, they carry the full investment cost until an ordinary sale reduces it proportionally. See the [worked example](DATA_ENTRY.md#checking-espp-investment-cost).
- Overview presents RSU/ESOP, ESPP and ESPP Wallet separately. ESPP combines delivered shares and awaiting-delivery purchases; ESPP Wallet shows payroll cash.

### Savings

- Total savings includes overdrafts. The account count and total follow the portfolio switcher. When at least two accounts have positive balances, a segmented bar shows their relative sizes using the account icon colors. Hide amounts also hides this bar.
- Use the shared detail tabs for Accounts and History. Accounts starts with the highest balance first. Sort by account name, balance or last update. Add account is in Savings actions.
- Each account is one edit button with a bank icon, name, portfolio when several are in view, exact displayed balance, pencil and last-saved date and time in the device’s local time. Desktop rows align the timestamps and balances. Phone cards put the timestamp below the balance. The editor also offers deletion with confirmation.
- Savings history shows daily balances as a line chart with the same range controls as Overview. It sums the selected portfolios’ daily savings snapshots, including zero and overdrawn days. The chart needs two days in range. It labels the last snapshot separately because the current balance can change between snapshots.

### Provident fund

- The summary shows PF balance, Employee, Employer, Interest and Pension (EPS) without explanatory notes. The balance includes employee and employer contributions plus interest and excludes EPS. On mobile the balance spans both columns. From 1024px all five figures share one row.
- Tabs are **Companies** and **Passbook**. Choose **PF actions › Add company** in the list toolbar. Company filters distinguish portfolios with the same company name. Select a company to open its passbook across all years. Returning to Companies clears the passbook filters.
- Companies: one row per company (and portfolio in All mode) with balance, pension, last wage month, start date, optional exit date and Tenure. Tenure counts completed months from the employment start to the earlier of today and the exit date. A missing anniversary day falls on the last day of that month. The table and mobile cards show years and remaining months, with “<1 mo” for a new job and “Not started” for a future start. Sort by Tenure uses the month count. The default order lists active companies first by start date descending; exited companies follow by exit date descending, then start date descending. On desktop, Company uses about one fifth of the table and long names wrap so amounts, dates and tenure share the remaining space. The passbook chevron follows the last word of a wrapped company name. Mobile cards reserve the header for the company, portfolio and actions so long names have room to wrap. PF balance and pension (EPS) share the first row, last wage month and tenure the second. Start and optional exit dates appear below a divider. Started and Exited use the same text treatment. Add company is separate from contribution entry. Each company row and mobile card has a three-dot menu with **Add wage**, **Add interest** and **Edit company**. Exited companies keep their history and offer only **Edit company**.
- Passbook: filters for company and financial year (of the transaction date). Each filter shows search above five choices, counting All. Closing it clears the search text. The desktop table has Company, Credited date, Wage month or an "Interest FY …" tag, Employee, Employer, Pension (EPS), header sorting and a totals row. Mobile cards default to most recent credit first; each card shows wage month or Interest, company, total, credited date, Employee, Employer and Pension (EPS) as separate readable rows with amounts kept on one line. Tap the card or use the desktop pencil to edit; delete from the dialog with confirmation.
- Company dialog: Portfolio, Company, Start date and optional Exit date. Contribution dialogs are separate: Type (Monthly / Interest; switching type never carries amounts over: Interest starts empty and credited today, Monthly refills the company's next wage month), Portfolio, Company, Wage month (Jan…Dec) and Wage year for monthly rows only, Transaction date (for interest, a hint names the financial year it counts for), Employee, Employer, and Pension (EPS) for monthly rows (empty = 0).

### PPF

- Tabs are **Yearly balances** and **Passbook**. The Account filter scopes the whole page, including the cards. Open Filter › Account above the list in either tab. **Add account** records the first investment and selects the new account if its portfolio is in view. All three creation actions share the PPF actions menu in the list toolbar.
- The summary shows PPF balance, Invested, Interest and the amount invested in the current financial year. The last figure shows a note only when the account has reached the deposit limit or multiple accounts are in scope.
- Yearly balances: financial year (with Over ₹1.5 lakh / Below ₹500 tags), Investment, Interest, Closing balance, filtered by account. Sorting does not change historical closing balances. Select a year to open its passbook and keep the account filter. Mobile cards: year and closing balance on top, then Investment and Interest each on its own line with the amount right-aligned, then any limit tags.
- The Account and Passbook financial-year filters show search above five choices, counting All. Closing the popup clears its search text.
- Passbook: the tab adds a financial-year filter to the account scope. Columns are Account (Interest tag), Date, Investment and Interest. Returning to Yearly balances clears the year filter. Clear All resets account, year and sort. Dialog: Type (Investment / Interest), Portfolio, Account (suggests known names), Date (hint names the FY it counts for), Amount.

### NPS

- Tabs are **Schemes**, **Yearly contributions** and **Contributions**. The Account filter scopes the whole page, including the cards. Choose Filter › Account in the NPS list toolbar. A portfolio can contain multiple NPS accounts. **Add account** records the first scheme and selects the new account if its portfolio is in view. Choose **NPS actions › Add contribution** in the list toolbar to prefill the selected account.
- Stat cards: NPS value (with a note only when a scheme has no NAV), Invested (self · employer when several accounts are in view), P&L with %, 1 Day Change, XIRR (a yearly %, or "—" with the reason). Five across from 1280px. Contributions for the current financial year are in Yearly contributions.
- Select a year in Yearly contributions to open Contributions filtered to it, keeping the account filter. Returning to Yearly contributions clears the year and contributor filters.
- Each account is a statement beside its scheme mix: Self + Employer = Invested, then P&L, then Value. This differs from the one-line account details on other pages because an NPS account has two contributors, and their split explains the value. XIRR and the units date follow the account name. From 768px the mix sits to the right and the actions beside the name; on phones the order is statement, mix, actions.
- Scheme rows show their class with the color it has in the mix bar. The contributor is plain text. Amounts never break between digits; the name wraps instead.
- On phones the three tabs list flat rows divided by hairlines, not cards, because the entries are short and repeat the same few fields. A contribution is one line: date, contributor, amount. A year is one line under a shared header: self, employer, total and to date, in compact INR; the year reads FY 2026–27, or FY 26–27 below 380px. A scheme has its mix color, name and value, then Units, NAV (date in brackets) and 1 Day Change on their own lines. Contributions name the account only when several are in view, on desktop too.
- Account details sit above the tabs and follow the account filter. They show value, invested, P&L, XIRR, units as of, a warning tag when a contribution is newer than the units, the scheme mix (E, C, G, A) as an allocation bar, and Add scheme, Update units (every scheme of the account plus the statement date, in one dialog).
- Schemes: desktop table (scheme with class tag, units, NAV with date and a Stale or No NAV tag, value, today) with a totals row; mobile cards. Tap or the pencil edits the scheme (class, name, code `SM` + six digits, units, units as of); delete from the dialog.
- Yearly contributions: self, employer, total and contributed to date per FY (April to March), filtered by account; cards on mobile.
- Contributions: the tab adds contributor and financial-year filters; date, account, By (Self / Employer tag), amount, with edit and delete.

### Fixed deposits

- Stat cards: FD value today (principal + interest so far), Principal (number of deposits), At maturity (with the interest to come), Next maturity (date, bank and days left; "None" when every FD has matured).
- A note when FDs have matured: they count at the maturity amount until renewed (add a new FD) or deleted.
- Active (soonest maturity first) and Matured (latest first) as card grids: one column on phones, two from 768px, three from 1280px. Each card: bank (Matured or Matures soon tag within 30 days; portfolio tag in All mode) and an edit button; the maturity amount, large, with the interest to earn (or "Interest paid out"); days left (with "About N months" from 60 days) over a progress bar of the term (primary colour, orange when maturing soon, green once matured; `role="progressbar"` with the percent and days left as its value text), the start and maturity dates under it; then Principal, Rate with compounding, and Value today.
- Dialog: Portfolio, Bank name, Date of investment and Maturity date (hint shows the term), Principal, Interest rate (% a year), Interest (Quarterly default, Monthly, Half-yearly, Yearly, Payout) and a live "Matures with ₹X (₹Y interest)" preview once the form is valid. Delete from the dialog with confirmation.

### Cards (monthly bill management)

The Monthly and Yearly tabs sit below the summary in the shared detail panel. Monthly shows the month selector and actions beside the tabs. Yearly shows Filter and Sort there. These controls wrap below the tabs on phones.

**Monthly** opens by default. **Yearly** (`/cards/year`) shows January through December for the selected year and portfolios. Filter by card or sort by month, bill count, awaiting statement count or amounts. Year arrows sit below the filters on phones to keep touch targets at least 44px wide.

Billed, paid and pending totals use the statement month even when payment falls in a different year. Missing amounts are excluded and counted as awaiting statement. A dash means no known amount, while ₹0 is a recorded zero. Open any month to manage all its bills in Monthly.

#### Summary and month navigation

The top summary covers all months in the selected portfolios. **Total pending** spans the first row on phones. **Next due** shows the card, the balance and the due date, reads **Overdue** once that date has passed, highlights overdue bills and bills due within three days, and reads “All clear” when nothing is pending. **Awaiting statement** counts bills missing an amount.

The selector opens on the current month. Use the arrows to browse. The calendar shortcut appears only when viewing another month and returns to the current month. The visible heading stays **Bills** to avoid repeating the month. The region’s accessible name includes the month and year.

**Earlier unpaid bills** appears above **Bills** and includes earlier statements still missing an amount. Both lists put overdue bills first and paid bills last. An empty month points to **Card actions** (⋯) when bills can be created. This menu offers **Add card** and creation of missing bills for eligible active cards. See the [monthly bill workflow](DATA_ENTRY.md#credit-card-bills).

#### Selected month totals

The three figures use the same statement month and portfolio selection as the bill list. Earlier unpaid bills and statements without amounts are excluded.

| Figure       | Calculation                                                                   |
| ------------ | ----------------------------------------------------------------------------- |
| Total billed | Sum of the full statement amounts, including settled bills                    |
| Paid         | Sum of payments recorded against those statements, regardless of payment date |
| Pending      | Sum of each statement’s remaining balance, with a minimum of zero per bill    |

On phones below 768px, centre each label and amount together in one of three equal columns with thin vertical dividers. This keeps a short value such as ₹0 directly under its label. Desktop totals remain right-aligned beside **Bills**.

#### Bills and saved cards

Desktop tables align Card, Amount, Paid, Balance, Due, Status and actions across both lists. Phones show individual cards with the due date on the left, the amount on the right and buttons at least 44px high below. Overdue balances and timing appear in red alongside a text status.

| Statement state     | Shared mobile and desktop actions                                                                                                                                                               |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Amount missing      | **Enter amount** opens the bill editor.                                                                                                                                                         |
| Balance outstanding | **Mark paid** records full settlement today; **Undo** in the toast restores the earlier payment. While saving, the button reads **Saving…** and further payment submissions are disabled. **Edit** handles partial payments, corrections and notes. |
| Settled             | **Edit** remains available for corrections.                                                                                                                                                     |

**Your cards** shows a tile for each saved card with its statement and due days and an edit control. A decorative miniature uses the same colour for the card and its bills. The name identifies the card because colours can repeat. Edit the card to change its days, portfolio or active status.

### Settings

Manage portfolios (add, edit the name and income tax slab in a dialog, reorder, deactivate; delete only with a strong warning because it removes that portfolio's holdings), theme (system/light/dark), manual price override for a stock or the USD/INR rate, latest retained job runs (three days of history, with status and time, or “No recent run”), and a Run now button for NAVs and prices (disabled for 30 minutes after a run, showing "Available again at …"; the result, a link to the GitHub run or the reason it did not start appears in the job's Result cell, or at the foot of its phone card, as a status message), export all data as JSON, app lock, sign out.
A job result names at most three symbols without a price, then says how many more; Data check lists them all.

Job runs uses the shared `DataTable`: Job, Status, Last run, Result and Run now from 1024px. From 768 to 1023px the time sits under the status so Run now stays in view without sideways scrolling. Below 768px each job is a row with its status tag at the top right and Run now below it.
While Data check, Manual prices and Job runs load, each keeps the height it had when last loaded (`appReserveHeight`, `shared/ui/reserve-height.directive.ts`), so the buttons below do not move under a tap. Heights are kept in the browser per window width, sizes only. The first visit on a device, or at a new width, has nothing to reserve and can still move.
Theme, Export, App lock and Account stack below Job runs on smaller screens and sit in two columns from 1280px.

**Data check** lists what cannot be valued. Each item opens the form that fixes it (`?edit=<id>` on its page, removed from the address once the form is open); an equity lot missing only the USD/INR rate has no form, and its hint points to Manual prices. "Settings › Data check" links on other pages scroll to the section and focus its heading.

**App lock** is off until a 6-digit PIN is set. Once on, the section offers the idle time (1 to 60 minutes, 5 by default), Face ID or fingerprint where the device has it, Lock now, Change PIN and Turn off. Changing or turning off asks for the current PIN.

### Lock screen

Covers the whole window at every width with a centered card: Face ID or fingerprint first when it is on, then the PIN field, then Forgot PIN. It is a native `<dialog>` opened with `showModal()` instead of the shared Optimus UI dialog, because it must sit above any open Optimus UI overlay, make it inert, and leave its unsaved input in place. The PIN field is the shared `PinInput`, also used in Settings. Here the sixth digit submits. Errors appear inline and say how many tries are left.

## Interaction details

- Place actions shared across all tabs in the list toolbar on Dividends, PF, PPF and NPS. Use a compact toolbar for contextual filters and tab-specific actions. Keep actions that require a specific company on its row. Do not place a second action row or repeat the tab name inside the panel. Group creation commands in the shared actions menu. All controls remain at least 44px on touch layouts.
- The Refresh button re-queries Supabase and checks for a new app version in the background. A downloaded update offers **Reload** without interrupting an edit. The icon spins while data loads (at least 0.6 s, so a fast refresh is still seen; dims instead with reduced motion). The "Updated" time shows on desktop and is announced to screen readers on every width.
- Data also re-queries by itself: on returning to the tab or app when it is over a minute old, and every 5 minutes while the app is visible (picks up job runs and edits made elsewhere). No Realtime subscriptions.
- Optimistic UI is not required; show a saving state then refresh the row.
- Form validation messages inline; number inputs use `inputmode="decimal"`.
- Every date field is the shared `app-date-input` (`shared/ui/date-input.ts`, Optimus UI DatePicker): shows "7 Nov 2026", stores `YYYY-MM-DD`, calendar over the page with Today and Clear, opened by clicking the field or pressing Down Arrow, weeks start on Monday; on phones the text box is read-only so the calendar opens instead of the keyboard.
- Every free-text field with suggestions (dividend and price-override symbols, PF company, PPF and NPS account) is the shared `app-suggest-input` (`shared/ui/suggest-input.ts`, Optimus UI AutoComplete), never a native `<datalist>`: suggestions starting with the typed text first, then those containing it; a button lists them all; any other text is still accepted. E2E finds the field by role: `getByRole('combobox', { name })`.
- All icon-only buttons have `aria-label`.

## Visual style

The sidebar, surface topbar, dashboard panels, and sign-in card adapt Sparked. Component styling comes from an Aura preset (`web/src/app/core/theme/preset.ts`) and app tokens (`web/src/styles.scss`). Use tokens, never inline hex.

- **Action color.** Settings → Theme → Accent colour selects an Aura palette for primary buttons, links, navigation, focus indicators and the phone header. Emerald is the default. Blue, Violet, Teal, Rose and Slate are also available. The browser stores the accent separately from System, Light or Dark mode. Light surfaces use darker shades for contrast. Financial gains, losses and chart series retain their own colours.
- **Surfaces:** the light canvas uses Aura slate 100 with white panels. Dark mode uses a zinc 950 canvas with zinc 900 panels. Tables use Sparked’s Aura content surfaces and row dividers in both themes. Sort controls are visible, the active sort icon uses the primary color, and a top divider separates pinned totals from data.
- **Text:** slate 950 for headings, slate 600 for body copy and `#646b78` for muted text in light mode. Dark mode uses white headings and lighter zinc body and muted text.
- **Gain/loss:** text color paired with a `+`/`-` sign. Light: up `#077a4a`, down `#cf202f`. Dark: up `#3cc68a`, down `#f0616d`.
- **Typography:** Inter (self-hosted, variable) for UI, with sentence-case table headings. Money, units, prices and percentages use JetBrains Mono with tabular figures (`.app-num`). Dates stay in Inter; table cells use tabular digits so they line up.
- **Shape:** cards, tables and centered dialogs use a 16px radius. Standard buttons, inputs and portfolio chips use 8px. Full-screen mobile dialogs meet the screen edges.
- **Depth:** surface contrast and a 1px hairline distinguish panels from the canvas.
- **Density:** from 1024px with a mouse or trackpad the root font size is 80% (`html` in `styles.scss`), so type, controls and spacing are all 80% of the sizes in this document. This is the owner's preferred view: 100% browser zoom looks as 80% zoom did before. The two small text sizes (`--app-size-support`, `--app-size-label`) are the exception: they stop at 12px on desktop, so use those variables for small text rather than a fixed size. Phones, tablets and touch screens keep the full sizes and their 44px targets. Write sizes in `rem` (px ÷ 16) so they follow the scale. Keep `px` only for breakpoints, hairlines, focus outlines, shadows and the 16px minimum for touch inputs.
- **Spacing:** 4px base unit (4, 8, 12, 16, 20, 24, 32, 48). Dense on desktop: no marketing-style 96px bands inside the app.
- Charts use CSS variables through the shared Chart.js wrapper. Overview uses four stable group colors in both themes. Each allocation legend button shows the amount, share and selection state. NPS retains the segmented AllocationBar.

### Typography

Use the `--app-size-*` and `--app-weight-*` variables in `web/src/styles.scss`. The sizes below are CSS pixels at the default root font size. Inter is for words and dates, including text next to amounts. For formatted notes that mix money and prose, use `app-inline-figures`.

| Role                                                       | Phone (390px) | Desktop (1440px) | Weight |
| ---------------------------------------------------------- | ------------: | ---------------: | -----: |
| Page title (20px on tablet)                                |            24 |               24 |    600 |
| Primary summary                                            |            20 |               24 |    500 |
| Secondary summary                                          |            18 |               22 |    500 |
| Account and bill balance (`.app-account-value`)            |            18 |               18 |    600 |
| Section heading, tab, main list amount (`.app-list-value`) |            16 |               16 |    600 |
| Table body                                                 |            16 |               16 |    400 |
| Table total                                                |            16 |               16 |    600 |
| Table header and form label                                |            14 |               14 |    600 |
| Summary label                                              |            13 |               13 |    500 |
| Supporting text and secondary figures                      |            13 |               13 |    400 |

Summary amounts scale between phone and desktop sizes. The Overview net worth figure keeps its larger, container-based size. Touch inputs retain their 16px minimum to avoid focus zoom.

## Responsive test matrix (Playwright)

For Overview, check the headline, signed contributions, portfolio selection and privacy in both themes. At 360px and 390px verify that both segmented controls span their containers without wrapping. Switch between 3M and 6M, change assets, confirm the chart stays visible without a view switch, and check the caption against the last date. Filter by Retirement and clear it. Confirm the denominator stays fixed. Test employee gains and losses after partial sales and check that private shares trigger the missing comparison note.

Run every page at 360x740, 390x844, 768x1024, 1024x768, 1440x900. Check page width, navigation at each breakpoint, and whether the Overview cards fit at 390x844. For Stocks and Mutual Funds, also check that the desktop table reaches the bottom page margin, including at 1440x1080 for Stocks. With enough rows to overflow, Page Down on the focused scroll area moves the rows while the page and table header stay in place.

For SIP & Redemptions, check desktop table sizing at 640px, 900px and 1080px heights. Short tables end at the final row. Long tables keep the header and monthly total visible while rows scroll internally. At 640px height, verify that scrolling over a fund row in the breakdown reaches the final folio with Close still visible. Exercise keyboard scrolling in iPhone WebKit.
