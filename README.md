# Portfolio Tracker

A private, free-to-host personal finance dashboard (mutual funds, Indian and US stocks, employee equity including RSUs, ESOPs and ESPP, savings, credit card dues, PF, PPF, NPS, fixed deposits and dividends) that replaces a Google Sheet. One owner login, several portfolios (for example Me and Wife). Responsive, installable on a phone, light and dark.

Live: deployed on Cloudflare Workers (sign-in only; not indexed by search engines)

## Stack
Angular 22 + Optimus UI (Sparked) + Tailwind for layout · Supabase (Postgres, Auth, Row Level Security) · Cloudflare Workers static assets (hosting) · GitHub Actions running Python 3.15 jobs (nightly NAVs, prices, daily snapshot, weekly encrypted backup).

## Status
**ESPP** supports salary deductions and sell to cover. Shares sold for tax reduce the number held while the remaining shares carry the full contribution. See [how ESPP gains are calculated](docs/DATA_ENTRY.md#checking-espp-investment-cost) and the [rollout for migrations 0036 and 0037](docs/RUNBOOK.md#espp-sell-to-cover-rollout).

Phases 0 to 20 are built and live. Phase 18 added CAMS transaction imports, closed mutual fund positions and XIRR. Phase 19 replaced the RSU page with the Employee Equity ledger, and Phase 20 added ESPP offerings, payroll wallets, purchases and sales. The owner confirmed the production migrations and deployment. Delivered ESPP shares still held count toward the Employee Equity total.

Phase 22 is available for local review. The [Overview guide](docs/DATA_ENTRY.md#reading-overview) explains net worth, Daily contributors, balance history and the interactive allocation breakdown. The portfolio picker opens beside its button at every screen size, and the desktop sidebar can collapse to icons. On phones, the header clears the top safe area and the bottom navigation hides while the keyboard is open. Savings shows Total savings above account balances and last-updated times, with one edit action per account. See the [UI specification](docs/UI_SPEC.md) and the [implementation plan](PLAN.md#status-update-this-when-work-lands) for review and verification status.

Recent maintenance hardened CI dependency installs, hash-locked Python dependencies with Renovate updates, and aligned SonarCloud's analysis scope with its current scanner behavior.

## Working on it with Claude Code
Open the repo and start a new chat with, for example:
> Read AGENTS.md, then the Status section of PLAN.md. <what you want to do>.

`CLAUDE.md` points Claude Code at `AGENTS.md`, which holds the rules, commands and conventions. The docs below are the source of truth for behaviour; keep them current when something changes.

## Files
| File | Purpose |
|---|---|
| `AGENTS.md` | Rules, commands and conventions for coding agents (read via `CLAUDE.md`) |
| `PLAN.md` | Status, then the phased plan with tasks and acceptance criteria |
| `docs/OPTIMUS_MIGRATION.md` | Migration summary, contributor conventions and build notes |
| `docs/ARCHITECTURE.md` | System design, folder layout, data flow, jobs, decisions |
| `docs/DATA_MODEL.md` | Tables, relationships, calculation formulas |
| [Table and toolbar changes](docs/TABLE_CHANGES.md) | Page-by-page controls, filtering, desktop sizing and mobile layouts |
| [Dividends, PF and PPF guide](docs/REPORTS.md) | Table layout, sorting, filters, passbooks and record actions |
| `docs/UI_SPEC.md` | Pages, components, responsive and accessibility rules |
| `docs/SECURITY.md` | Security requirements and the go-live checklist |
| `docs/RUNBOOK.md` | Operating it: backups and restore, job failures, key rotation, everyday tasks |
| `docs/DATA_ENTRY.md` | Loading your own data (CSV headers, order, SQL) |
| `docs/SHEET_MAPPING.md` | How the old Google Sheet maps to the database |
| `supabase/migrations/` | Schema with Row Level Security (numbered, never edited after applying) |
| `.env.example` | Environment variables for local development |
