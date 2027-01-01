# Portfolio Tracker

A private, free-to-host personal finance dashboard that replaces a Google Sheet. One owner login, several portfolios (for example Me and Wife). Responsive, installable on a phone, light and dark.

It tracks:
- **Investments:** mutual funds (with SIPs, redemptions and XIRR), Indian and US stocks, dividends, and employee equity (RSU, ESOP and ESPP)
- **Savings and retirement:** savings accounts, fixed deposits, PF, PPF and NPS
- **Everything else:** everyday expenses and income with monthly budgets, insurance policies, monthly credit card bills, and the figures for Schedule FA of the Indian tax return

Indian stocks can be synced from Zerodha Kite and mutual funds from CAMS statements. US stocks can be compared with an INDmoney account. NAVs and prices update on a schedule.

The site is live on Cloudflare Workers. It is sign-in only and not indexed by search engines. [PLAN.md](PLAN.md) says what is built and what is still open.

## Stack
Angular 22 + Optimus UI (Sparked) + Tailwind for layout · Supabase (Postgres, Auth, Row Level Security) · Cloudflare Workers (static assets and a small `/api` Worker) · GitHub Actions running Python 3.15 jobs (NAVs, prices, daily snapshot, weekly encrypted backup).

## Run it locally
You need Node (version in `web/.node-version`) and Docker.

```bash
cd web
npm ci
npm run db:start
npm run start:local
```

Open http://localhost:4300 and sign in as `test@portfolio-tracker.com`. The sign-in email arrives in Mailpit at http://127.0.0.1:54324. All other commands are in [AGENTS.md](AGENTS.md#commands-keep-this-list-current).

## Working on it with Claude Code
Open the repo and start a new chat with, for example:
> Read AGENTS.md, then the Status section of PLAN.md. <what you want to do>.

`CLAUDE.md` points Claude Code at `AGENTS.md`, which holds the rules, commands and conventions. The docs below are the source of truth for behaviour; keep them current when something changes.

## Documents
| File | Purpose |
|---|---|
| [Owner guide](docs/DATA_ENTRY.md) | Using the app, importing files and loading data |
| [Dividends, PF and PPF](docs/REPORTS.md) | How those three pages work |
| [Runbook](docs/RUNBOOK.md) | Operating it: job failures, backups and restore, key rotation, setup of each integration |
| [Architecture](docs/ARCHITECTURE.md) | System design, folder layout, data flow, jobs, decisions |
| [Data model](docs/DATA_MODEL.md) | Tables, relationships, calculation formulas |
| [UI specification](docs/UI_SPEC.md) | Pages, components, responsive and accessibility rules |
| [Table and toolbar controls](docs/TABLE_CHANGES.md) | Filters, sorting and actions on each page |
| [Optimus UI guide](docs/OPTIMUS_MIGRATION.md) | UI library conventions and migration history |
| [Security](docs/SECURITY.md) | Security requirements and the go-live checklist |
| [Sheet mapping](docs/SHEET_MAPPING.md) | How the old Google Sheet maps to the database |
| [CAMS server setup](scripts/tools/cams/README.md) | Running the CAMS import on your own Linux server |
| [Plan](PLAN.md) | Status, open items, then the phases with their acceptance criteria |
| [Agent instructions](AGENTS.md) | Rules, commands and conventions for coding agents |
