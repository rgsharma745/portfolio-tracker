# Optimus UI and Sparked migration

The Angular 22 tracker moved from PrimeNG 22 to Optimus UI 2.x. The migration was manual so imports, provider configuration, templates, events, overlays and pass-through hooks could be checked against the installed package. The package lock records the exact versions used by CI.

The UI uses the MIT-licensed [Sparked revision 3bf4cce](https://github.com/openng-org/sparked/tree/3bf4cce4c200a551c8e874f98f905e0fc261c5d5) as its visual reference. The reused layout code carries the [upstream license notice](../web/SPARKED-LICENSE.md).

## What changed

| Area | Tracker behavior |
|---|---|
| Dependencies and theme | Imports use `@openng/optimus-ui`; the Sparked-derived Aura preset comes from `@openng/optimus-ui-themes`. OpenNG Icons supplies the icon stylesheet. PrimeNG packages, license generation and PrimeNG-specific Renovate rules were removed. |
| Shell and sign-in | The desktop top bar spans the window with the logo, menu toggle, compact page title, portfolio picker and utility controls. The inset sidebar collapses to icons. Tablet uses the icon rail and mobile uses bottom navigation and a More sheet. The sign-in layout adapts Sparked around the existing magic-link and one-time-code flow. |
| Overview | Net worth leads the [dashboard](UI_SPEC.md#overview). Daily contributors and history use Optimus segmented controls. The shared chart header aligns the balance change and date with Chart/Data. The allocation ring filters the shared table and mobile cards. |
| Tables and detail views | Shared tables use Aura surfaces, visible sort indicators, right-aligned numeric headings and pinned headers and totals where applicable. Mobile holdings use cards. SIP, Dividends, RSU/ESOP, ESPP, PF, PPF and NPS share scrollable detail tabs. Group Filter and the current sort together immediately before the actions menu. Dividend years and SIP periods use chevrons for drill-down. |
| Editors and filters | Equity editors and the manual-price Market picker use Optimus Select. US ledger duplicate choices use Checkbox. Equity notes use `pTextarea`. Lists share [ListFilters](../web/src/app/shared/ui/list-filters.ts) at every width. |
| Feedback and imports | Successful adds, edits and deletes use dismissible success toasts. Validation, operation errors, import counts and skipped items are shown inline. The stock CSV picker supports selection or drag-and-drop, local parsing, preview and explicit confirmation. |
| SIP & Redemptions | Monthly offers Financial year (April–March) and Calendar year (January–December), each with its own selected year and subtotal. The annual summary tabs remain available. |

## Working with Optimus UI

- Import components from their own entry point, such as `@openng/optimus-ui/select`. Check [Optimus UI documentation](https://optimus.openng.org/) against the installed version before using a new input, event, template or pass-through hook. A `p-*` tag or `p*` directive can still be an Optimus API.
- The app config uses [`provideOptimusTheme`](../web/src/app/core/theme/theme.config.ts). Add the Aura tokens for newly used components to the [app preset](../web/src/app/core/theme/preset.ts). Use theme tokens for component overrides and preserve the `theme, base, optimus, components, utilities` layer order in [Tailwind](../web/src/tailwind.css). The preset follows the `.app-dark` class and supports system, light and dark preferences.
- Reuse [DataTable](../web/src/app/shared/ui/data-table.ts), [DateInput](../web/src/app/shared/ui/date-input.ts), [SuggestInput](../web/src/app/shared/ui/suggest-input.ts) and [EditDialog](../web/src/app/shared/ui/edit-dialog.ts). DataTable owns the table/card switch and pass-through hooks. Pages own sorting state. Clickable rows include a native button for keyboard activation. Plain row and navigation buttons and simple disclosures can keep their native semantics.
- For explicit selects, give the interactive combobox an accessible name. For tabs, use the `tabList` pass-through section for the accessible name and the shared `detail-tabs`, `list-tools` and `list-commands` styles. Keep focus visible and check touch targets and wrapping at 360px.
- Use [SuccessNotifications](../web/src/app/shared/ui/success-notifications.ts) after a user write succeeds. Shared dialog forms already publish save and delete confirmations. Keep errors beside the relevant controls, and retain a CSV preview and confirmation before changing data.
- In Playwright, use roles and accessible names, `chooseOption()` for Optimus Select and `pickDate()` for calendars. Select popups can be appended to the body. Use `animationsDone()` for checks affected by overlay transitions. Exercise keyboard operation and focus return when changing dialogs or popups.

## Build and rollout

Use the normal npm and Cloudflare Workers static-build workflow. The legacy `NG_APP_PRIMEUI_LICENSE` variable is obsolete and can be removed from local and hosting build settings. Keep the Supabase public URL and anon key settings, existing CSP, and existing scheduled jobs. The migration requires no database migration.

The migration and follow-ups were verified with lint, TypeScript, app and Worker suites, the production build, and the bundle secret scan. Browser verification covered 1440×900 desktop Chrome, 390×844 mobile Chrome, and iPhone WebKit, with light and dark axe audits and a 360px overflow check. The production build has an existing warning for the shell stylesheet budget. Use the [contributor commands](../AGENTS.md#commands-fill-in-as-they-are-created-keep-this-list-current) and [UI verification guidance](UI_SPEC.md) when changing these patterns.
