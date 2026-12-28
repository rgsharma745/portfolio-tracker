# Runbook

How to run, fix and recover the portfolio tracker. Commands run from the repo root unless a step says otherwise. Anything marked *secret* goes only where the step says, never in git, chat or a ticket.

## Where things live
| What | Where |
|---|---|
| Site | Your Cloudflare Workers URL (Cloudflare › Workers & Pages › `portfolio-tracker`; deploys on every push to `main`) |
| Database and sign-in | Supabase project (Authentication, Table Editor, Project Settings › API Keys) |
| Scheduled jobs and backups | GitHub › Actions (NAV, Prices, Snapshot, Backup, Keep-alive) |
| Job results | The app: Settings › Job runs |
| Sign-in emails | Supabase › Authentication › Emails (custom SMTP: Gmail with an App Password) |
| Backup key (private) | Your password manager, note "Portfolio backup key" |
| Dependency updates | GitHub issue "Dependency Dashboard" (Renovate) |

Secrets and where each one is set:
| Secret | Used by | Set in |
|---|---|---|
| Supabase URL + publishable (anon) key | the site (public by design) | Cloudflare › Worker › Settings › Build › Variables and secrets (`NG_APP_SUPABASE_URL`, `NG_APP_SUPABASE_ANON_KEY`) |
| Supabase secret (service role) key *secret* | the jobs only | GitHub › Settings › Secrets › Actions `SUPABASE_SERVICE_ROLE_KEY` (and `SUPABASE_URL`) |
| age public key | the Backup job | GitHub secret `BACKUP_AGE_RECIPIENT` |
| Backup repo deploy key *secret* | the Backup job, to push to `portfolio-tracker-backups` only | GitHub secret `BACKUP_DEPLOY_KEY`; its public half is in the backup repo › Settings › Deploy keys |
| age private key *secret* | you, to decrypt | password manager only |
| Gmail App Password *secret* | Supabase SMTP | Supabase › Authentication › Emails › SMTP Settings |
| Supabase URL + publishable key, `GITHUB_REPO` | the Run now Worker | Cloudflare › Worker › Settings › Variables and secrets (runtime, *not* Build): `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `GITHUB_REPO` as Text |
| GitHub fine-grained token *secret* | the Run now Worker | same place, `GITHUB_TOKEN` as Secret |

## Backups

**What is backed up:** every row of your own data (portfolios, mutual fund holdings and imported transactions, stocks, foreign stock trades and wallet movements, the employee equity ledger including ESPP, savings, cards, bills, PF and PPF entries, NPS holdings and contributions, fixed deposits, insurance policies and their premium payments, dividends, Schedule FA company details, history and settings), every Sunday 08:41 IST. Market data (NAVs, prices, USD/INR) is not: the jobs fetch it again. Backups are encrypted before they are written and committed to the private repo `portfolio-tracker-backups`, where they do not expire.

**Make the key (once):** `age-keygen -o ~/portfolio-backup-key.txt`, save the file in your password manager, and put the printed `age1…` public key in the GitHub secret `BACKUP_AGE_RECIPIENT`. Without the private key no one, including you, can read the backups.

**Key type:** use a post-quantum key, whose public key starts with `age1pq1`. `age-keygen` makes one by default from age 1.4.0. The older type (`age1…` without `pq1`) still works in 1.4.0 with a warning, but a later version will refuse to encrypt with it by default, which would stop the Backup job. To replace one, see [Backup key](#rotate-keys). Encrypting or restoring with a post-quantum key needs age 1.3.0 or later (`age --version`).

**Which key opens which backup:** backups up to 27 Dec 2026 need the older key; from 28 Dec 2026 they need the post-quantum key. Keep both.

**Make the private repo (once):** the workflow expects it to be named after this repo plus `-backups`, with a `main` branch. Run these one at a time from this repo's folder, signed in to `gh`:
```
gh repo create portfolio-tracker-backups --private --add-readme
ssh-keygen -t ed25519 -N '' -C portfolio-backup -f ~/portfolio-backup-deploy
gh repo deploy-key add ~/portfolio-backup-deploy.pub --repo "$(gh api user --jq .login)/portfolio-tracker-backups" --title "Backup job" --allow-write
gh secret set BACKUP_DEPLOY_KEY < ~/portfolio-backup-deploy
rm ~/portfolio-backup-deploy ~/portfolio-backup-deploy.pub
```
Then run Actions › Backup › Run workflow and check that the file appears in the backup repo. You do not need to keep a copy of the deploy key: make a new one if it is lost.

**Get a backup:** open the private repo `portfolio-tracker-backups` on GitHub, select `backup-YYYY-MM-DD.json.age` and download it. For a fresh one first: this repo › Actions › Backup › Run workflow. A second backup on the same day replaces that day's file; the earlier one stays in the repo's history.

**Look inside (optional):** `age -d -i ~/portfolio-backup-key.txt backup-YYYY-MM-DD.json.age | head -c 300`. Delete any decrypted copy afterwards: it is your data in plain text.

### Restore a backup
`scripts/tools/restore.py` puts a backup back. It reads the `.age` file directly (decrypted in memory), always shows a plan first (rows in the backup and in the database now) and asks you to type `RESTORE`. It prints table names and counts only, never your data. If anything fails it puts the database back as it was.

Install uv and age (`brew install uv age` on macOS), then run `cd scripts && uv sync --locked` to set up the Python 3.15 environment. Run the sync again after dependency updates.

Give the script the target project without leaving the secret key in your shell history:
```
cd scripts
export SUPABASE_URL=https://<project>.supabase.co
read -s "SUPABASE_SERVICE_ROLE_KEY?Supabase secret key: "; export SUPABASE_SERVICE_ROLE_KEY; echo
```

**A. Rows were lost or broken, same project.** Restore exactly the backup, replacing what is there now (changes made after the backup are lost, so take a fresh backup first if in doubt):
```
.venv/bin/python -m tools.restore ~/Downloads/backup-YYYY-MM-DD.json.age \
  --identity ~/portfolio-backup-key.txt --replace
```

**B. The project is gone: start a new one.**
1. Create a Supabase project (free tier). Project Settings › Data API: enabled, "Automatically expose new tables" off.
2. SQL editor: run `supabase/migrations/0001_init.sql` (and any later numbered files, in order).
3. Authentication: turn off "Allow new users to sign up"; add your user (Users › Add user, your email); set Site URL and redirect URLs to the site and `http://localhost:4200/**`; set up SMTP and the Magic link template (below).
4. Point the site and jobs at it: Cloudflare build variables `NG_APP_SUPABASE_URL` / `NG_APP_SUPABASE_ANON_KEY`, then Deployments › Retry the latest build; GitHub secrets `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`.
5. Restore into your new user (its id differs from the old project's):
   ```
   .venv/bin/python -m tools.restore ~/Downloads/backup-YYYY-MM-DD.json.age \
     --identity ~/portfolio-backup-key.txt --owner-email you@example.com
   ```
6. Run NAV, then Prices, then Snapshot from GitHub › Actions, and check the Overview totals.

**Rehearse a restore (recommended once a year):** restore a real backup into the local database, never production, and look at it in the app:
```
cd web && npm run db:start && cd ../scripts
export SUPABASE_URL=http://127.0.0.1:54321
export SUPABASE_SERVICE_ROLE_KEY=$(cd .. && npx -y supabase@3.8.0 status -o json | python3 -c 'import json,sys;print(json.load(sys.stdin)["SERVICE_ROLE_KEY"])')
.venv/bin/python -m tools.restore ~/Downloads/backup-YYYY-MM-DD.json.age \
  --identity ~/portfolio-backup-key.txt --owner-email test@portfolio-tracker.com --replace
```
Then `cd ../web && npm run start:local`, sign in as `test@portfolio-tracker.com` (link in Mailpit, http://127.0.0.1:54324) and compare with the live site. Afterwards `npm run db:reset` wipes the local copy.

## Employee equity and ESPP rollout

The owner confirmed that production migrations `0014`–`0019` are applied and that RSU/ESOP and ESPP are deployed. Apply `0022_split_equity_snapshots.sql` before deploying the separate history series.

### ESPP sell-to-cover rollout

1. After `0035`, apply [0036](../supabase/migrations/0036_espp_sell_to_cover.sql) and then [0037](../supabase/migrations/0037_espp_full_investment_cost.sql). If `0036` is already applied, only `0037` is needed. The app and snapshot job require the purchase fields and lot view introduced in `0036`.
2. Refresh installed app copies. Existing salary deductions keep their original cost. Older backups without tax fields restore as salary deductions with unknown actual tax. New purchases default to **Sell to cover**.
3. Check a delivered sell-to-cover purchase against the [investment cost example](DATA_ENTRY.md#checking-espp-investment-cost). Before any ordinary sale, the cost of the remaining shares should equal the full contribution. The view recalculates existing realized and unrealized gains automatically. No purchase edits or reimport are required.
4. Verify the next snapshot in Settings. Pending purchases with shares left after tax contribute the full cost. Delivered shares contribute their remaining market value. Earlier snapshots stay unchanged.

### Post-deployment checks

1. Refresh any installed app copies. Check that Overview reflects the shares held in RSU/ESOP and ESPP. Review any manual price marked “choose market”, re-enter it under the intended market, then remove the old entry.
2. Verify the first production price, snapshot and backup runs after the rollout in Settings › Job runs or GitHub Actions.
3. Reconcile a completed offering using **ESPP**. Compare deductions, refunds and purchase debits against payroll records, compare share quantities against the broker statement and check the payroll gain separately. Adjust any overlapping Stocks position after confirming the share lots. See [the data entry guide](DATA_ENTRY.md#espp).

### Earlier schema and backups

- Migrations `0014`–`0017` replaced the legacy RSU grant table and renamed the RSU snapshot column. On the older schema, the cutover procedure called for an encrypted backup and clearing the legacy `rsu_vested_value` column before applying the migrations to preserve the other snapshot values.
- A backup from before the Employee Equity cutover restores other assets and skips legacy RSU rows and snapshot amounts. Recover the legacy grant rows in a temporary local project on the older schema.
- Migrations `0018` and `0019` added ESPP. Backups from before ESPP restore with empty ESPP tables. The new snapshot fields start at zero for older days.
- Migration `0022` renames the preserved combined snapshot column to `rsu_esop_value` and adds `espp_value`. Older combined values cannot be split without historical market prices, so ESPP delivered-share history starts at zero and becomes accurate from the first new snapshot.
- Migrations `0046` and `0047` store Indian and US stocks separately in the snapshots (`india_stocks_value`, `us_stocks_value`). Apply both in order immediately before pushing: `0047` renames `stocks_value`, so the previously deployed app cannot draw Net worth or stock history, and the previous snapshot job fails, until the new version is out. Older days stay combined and appear under Indian Stocks and All Stocks. The US Stocks chart needs two daily snapshots. Take a new backup after applying them: a backup that still has `stocks_value` cannot be restored.
- Migration `0048` adds the invested columns to the snapshots. Apply it after `0047`, before pushing: the snapshot job writes them. Earlier days have no invested amount; mutual funds can be filled from the imported transactions (see Fill past mutual fund cost below).
- Migration `0049` adds the Schedule FA tables and company details. Apply it before pushing: the app and the weekly backup read the new columns and table.
- Migration `0050` adds the fund category to the latest NAVs. Apply it before pushing: the NAV job sends the category. Then run Fetch NAV once; until it has run, long-term and short-term units show the fund type as unclear.
- Migration `0051` adds the stamp duty to mutual fund purchases. Apply it before pushing: the CAMS import and the XIRR job use the column. Then import a CAMS statement covering your full history once to fill in the duty on saved purchases.
- Migration `0054` adds statements requested by hand to Sync from CAMS. Apply it first, then update the server's checkout if the CAMS job runs there, then push. The new job reads the new column, and an older job can miss an email that arrived before the sync was started.
- XIRR counts reversed purchases as money returned, so a reversal that an earlier import also saved as a redemption would count twice. Before pushing that change, look for such pairs in the SQL Editor, check each one, and delete the redemption row. No rows means nothing to do:

  ```sql
  select d.id, d.scheme_name, d.transaction_date
  from public.mf_transactions d
  join public.mf_transactions r using (owner_id, portfolio_id, folio, transaction_date, description, amount, units)
  where d.transaction_type = 'REDEMPTION' and r.transaction_type = 'REVERSAL'
    and r.scheme_code is not distinct from d.scheme_code
    and r.nav is not distinct from d.nav and r.balance is not distinct from d.balance;
  ```
- Migration `0052` adds the income tax slab to portfolios. Apply it before pushing: editing a portfolio writes the column.
- Migration `0055` adds insurance policies. Apply it before pushing: the weekly backup and the app's export read the new table and fail without it.
- Migration `0056` adds insurance premium payments. Apply it after `0055` and before pushing: the Insurance page, the weekly backup and the app's export read the new table and fail without it.

## US equity ledger rollout

Apply migrations `0027` through `0035` in order before deploying the app and jobs. Before applying `0035`, keep a backup with the old schema so you can reference manually entered cost totals. The migration converts historical splits to opening share counts and rebuilds cost from the trade ledger. Migration and restore stop if an adjustment has no open trade lots on its effective date. Backup restore rebuilds holdings from trades and recorded share adjustments. Existing US holdings remain visible until you confirm the fresh start for their portfolio. After importing, run Prices and check the portfolio’s shares and wallet cash against the broker statement. Overview History shows wallet value from the first new snapshot.

## Jobs

| Job | When (IST) | Writes |
|---|---|---|
| NAV | 23:37 daily, retry 08:17 | mutual fund NAVs (AMFI) for the codes you hold |
| Prices | 19:13 Mon–Fri, 04:23 Tue–Sat (after the US close) | stock prices for the symbols you hold, including US extended-hours quotes when available, and USD/INR |
| Schedule FA data | by hand only | daily closes of the US shares you held and SBI's USD/INR buying rate, up to the last finished trading day |
| Snapshot | 08:37 daily | one history row per active portfolio (separate Mutual Funds, Indian Stocks and US Stocks views in Overview History, plus PF, PPF, NPS and FD) |
| Backup | Sunday 08:41 | encrypted backup, committed to the private repo `portfolio-tracker-backups` |
| Keep-alive | Wednesday 11:19 | one tiny query so the free project never pauses |

Schedules are set in IST in the workflow files (`timezone: Asia/Kolkata`). GitHub can still start a scheduled run late (on 5 Nov 2026 the NAV run started over 5 hours late) or, under heavy load, skip it; the odd minutes make that less likely. If NAVs look stale, use Settings › Job runs › Run now. GitHub emails the owner when a job fails.

Settings › Job runs shows the latest retained result per job. After recording a success or failure, the runner deletes all `job_runs` rows started more than 72 hours earlier. If cleanup fails, the workflow logs a warning and the next run tries again. Weekly jobs show “No recent run” once their result expires. Check GitHub Actions for older runs.

**Jobs start late or not at all:** NAVs and prices are started by Cloudflare Cron Triggers (Cloudflare › Workers › portfolio-tracker › Settings › Triggers lists them; Observability › Logs shows `schedule: started …` or `schedule: GitHub did not start …`). A 401 or 403 from GitHub means the Worker's `GITHUB_TOKEN` expired or lost Actions write: create a new fine-grained token and set it as the Worker secret. Without the Worker, the GitHub schedules still run, only hours late. The snapshot follows the morning NAV run; if it is missing, check that NAV run, or run Snapshot by hand.

**Run a job by hand:** in the app, Settings › Job runs › Run now (NAVs, which also refreshes NPS NAVs, and prices; once every 30 minutes per job). Or GitHub › Actions › the job › Run workflow (or `gh workflow run nav.yml`), which has no lock. Jobs are idempotent: re-running one is always safe.

**Run a job from your machine against production:** once, `cp scripts/.env.prod.example scripts/.env.prod`, fill in the project URL and the secret key (plus `BACKUP_AGE_RECIPIENT` for `backup`), and `chmod 600 scripts/.env.prod` (git-ignored; never commit it; the tools refuse the file if other users can read it). Then `cd scripts && .venv/bin/python -m tools.run_prod fetch_prices` (or any job from `--list`). It shows the project host, asks `Run it? [y/N]` (`--yes` skips that), runs the job exactly as GitHub Actions does and records it in Job runs. No 30-minute lock. It accepts only a `https://<ref>.supabase.co` URL, refuses the publishable/anon key and a legacy key that has expired or belongs to another project, and never prints the key. It runs the jobs only, never the pytest suite (the job tests write market data).

**Import mutual-fund transactions:** see `docs/DATA_ENTRY.md` for the supported CAMS statement format. Run `cd scripts && .venv/bin/python -m tools.import_cas /path/to/statement.pdf` for a read-only preview; if needed, select one portfolio for the entire PDF (or specify `--portfolio NAME`). The importer includes zero-unit positions and skips STT, stamp duty and miscellaneous ledger rows. Preview rejects ambiguous holding matches and transactions already assigned to another portfolio. Add `--apply` only after confirming the preview, and type `IMPORT` at the prompt. The CLI uses the same protected `.env.prod` file, but unlike `tools.run_prod`, it explicitly confirms each write and does not create a `job_runs` row. Keep the original PDF and password local. Re-running the same statement is safe; matching holdings are replaced with the statement's closing units and cost. It does not remove holdings absent from the statement.

**Fill past mutual fund cost:** snapshots taken before migration `0048` have no invested amount. After applying it, preview with `cd scripts && .venv/bin/python -m tools.backfill_mf_invested` (reads `.env.prod`; `--local` uses the local stack), then add `--apply` and type `BACKFILL`. It replays the imported CAMS transactions first in, first out and writes only `mf_invested`, only where it is empty, so re-running is safe. It leaves a portfolio alone when its current fund units do not match its transactions (for example a fund added by hand), and a day alone when the cost cannot be proven. Amounts exclude stamp duty (about 0.005%), which the import skips. It prints counts and dates, never amounts.

**Run now says:**
| Message | Cause | Fix |
|---|---|---|
| Already run in the last 30 minutes | the lock is working | wait until the time shown, or use GitHub › Actions |
| Running jobs from the website is not set up | a Worker variable is missing | set the four values in "Set up Run now" below |
| Could not confirm that GitHub started the job | `GITHUB_TOKEN` expired, revoked or lacks Actions write; or `GITHUB_REPO` is wrong | check the Worker logs and GitHub Actions, fix the token or repo if needed, and retry after the cooldown |
| Sign in again | the session expired | sign in again |

### Set up Run now (once)
1. GitHub › Settings › Developer settings › Fine-grained tokens › Generate new token. Repository access: **only this repository**. Permissions: **Actions: Read and write** (nothing else). Pick an expiry and put the date in your calendar.
2. Cloudflare › Workers & Pages › `portfolio-tracker` › Settings › Variables and secrets (runtime, not Build): add `SUPABASE_URL` and `SUPABASE_ANON_KEY` (the same values as the `NG_APP_*` build variables), `GITHUB_REPO` (`owner/repo`) as Text, and `GITHUB_TOKEN` as Secret.
3. Apply `supabase/migrations/0002_job_triggers.sql`, then `0003_tighten_shared_tables.sql`, to the production project (SQL editor or `supabase db push`), before the push that deploys the button.
4. Open Settings › Job runs › Run now on NAVs. The row says "Started", a run appears in GitHub › Actions › NAV, and its result shows in Job runs a minute or two later.

**A job failed:** open the run in GitHub › Actions, read the last lines of the log (the same message is in Settings › Job runs), then:
| Message | Cause | Fix |
|---|---|---|
| `SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set`, or `Could not read … (HTTP 401)` | secret missing or rotated | update the GitHub secret, re-run |
| NAV: `The AMFI file looked empty or broken` | AMFI's file was down or half-written | re-run later (the 08:17 retry usually fixes it) |
| NAV: codes `not found in the AMFI file` (success with a warning) | a fund's scheme code is wrong or the fund was merged | fix the code on the Mutual Funds page (amfiindia.com or mfapi.in) |
| Prices: `No prices could be fetched` | NSE and Yahoo both unreachable | re-run later; meanwhile Settings › Manual prices |
| Prices: `no price for SYMBOL` | the symbol is wrong or delisted | fix it on the Stocks page, or set a manual price |
| Prices: `Could not fetch the USD/INR rate from any source` | Frankfurter and Yahoo both down | re-run later, or set USD/INR in Settings › Manual prices |
| Backup: `BACKUP_AGE_RECIPIENT must be an age public key` | secret missing or wrong | set it to the `age1…` line from your key file |
| Backup: fails at `Check out the backup repo` | the repo, its `main` branch or `BACKUP_DEPLOY_KEY` is missing | follow "Make the private repo" under Backups |
| Backup: `The backup repo is public` | its visibility was changed | make it private in the repo's Settings, re-run |
| Backup: `Could not check that the backup repo is private` | GitHub's API failed, or the repo was renamed | re-run later; if it repeats, check that the repo is still named `portfolio-tracker-backups` |
| Backup: `git could not save the backup` | the deploy key is read-only, or GitHub is down | add the key again with write access, or re-run later |
| HTTP 5xx from Supabase, or the project shows "Paused" | outage or a paused free project | Supabase dashboard › Restore project; re-run the jobs |

A price is wrong or a source is down for days: Settings › Manual prices sets the price (or USD/INR) by hand; the jobs leave it alone until you remove it.

### Set up Sync from Kite (once per Zerodha account)
1. On developers.kite.trade, open the Kite Connect app for that Zerodha account and set **Redirect URL** to `https://<your site>/stocks/kite-callback`. Check that the app's plan includes portfolio/holdings access. A Kite Connect app can log in only its own Zerodha client, so each person needs their own app.
2. Cloudflare › Workers & Pages › `portfolio-tracker` › Settings › Variables and secrets (runtime): add `KITE_ACCOUNTS` as **Secret**, a single-line JSON list with one entry per app: `[{"id":"a1","label":"Account one","api_key":"…","api_secret":"…"},{"id":"a2","label":"Account two","api_key":"…","api_secret":"…"}]`. `id` is letters, digits, `-` or `_` (up to 32). `label` is what the app shows. `SUPABASE_URL` and `SUPABASE_ANON_KEY` must already be set (see Run now).
3. Open Indian stocks › ⋯ › **Sync from Kite**, choose the account and portfolio, log in at Zerodha, and compare the preview with Kite's Holdings page before importing.
4. Locally, against the local database: run `npm run db:start` in `web/`, copy `.dev.vars.example` to `.dev.vars` (local `SUPABASE_URL` and `SUPABASE_ANON_KEY` from `npx supabase status`, plus `KITE_ACCOUNTS`), then `npm run build && npx wrangler dev` (port 8787) in one terminal and `npm run start:local` (port 4300, proxies `/api` to the Worker) in another. Sign in as `test@portfolio-tracker.com` (magic link in Mailpit, http://127.0.0.1:54324). Zerodha redirects to the app's registered URL, so set the Kite app's redirect URL to `http://localhost:4300/stocks/kite-callback` while testing (or use a second Kite app), then set it back. The Worker and the app must use the same Supabase project: the Worker checks the app's session against `SUPABASE_URL`.

**Sync from Kite failed:** "The Zerodha login expired or was already used" means the request token was more than a few minutes old or was reused. Sync again. "Kite sync is not set up" means `KITE_ACCOUNTS` is missing or malformed (Workers Logs show `kite: KITE_ACCOUNTS …`). "Could not reach Zerodha" means Zerodha was down or refused the API key, so check the key and the app's subscription on developers.kite.trade. To rotate a Kite secret, regenerate it on developers.kite.trade and update `KITE_ACCOUNTS`.

### Set up the CAMS sync job
1. Apply `supabase/migrations/0042_cams_syncs.sql`, `0043_cams_check_sooner.sql`, `0044_last_sync_settings.sql`, `0045_cams_runner.sql` and `0054_cams_manual_request.sql` to production, in that order. Apply `0045` and `0054` before pushing: the app, Worker and job all need them.
2. GitHub › Settings › Environments: create `cams` and limit its deployment branches to `main`.
3. In that environment add two secrets:
   - `CAMS_INVESTORS`: a single-line JSON list with one entry per investor: `[{"id":"a1","email":"investor@example.com","pan":"…","pdf_password":"…","gmail_app_password":"…"}]`. `id` is letters, digits, `-` or `_` (up to 32); it is stored in the database but never logged. `pan` is optional: leave it out to keep it off GitHub, unless two investors share the same `email` or one email has folios under several PANs. With it, a statement that prints another PAN is refused. A statement with more than one PAN is always refused. `portfolio` is only for the terminal command ([setup](../scripts/tools/cams/README.md)); the app chooses the portfolio per request. Add `gmail_email` if the statement reaches a different Gmail address, for example a separate account that receives only CAMS emails through a Gmail forwarding filter; `gmail_app_password` then belongs to that account. `pdf_password` is the one the job sets on each statement.
   - `CAMS_OWNER_ID`: your user ID from Supabase › Authentication › Users.
4. Push, then Actions › CAMS › Run workflow with **dry run** ticked. It tests each Gmail sign-in and fills the CAMS form without submitting it. A successful run, dry or not, disappears from Actions a few seconds after it ends (`cams-cleanup.yml` deletes it with its public logs): watch it live, or read a missing run as passed. Failed and cancelled runs stay.
5. Queue one real sync in the Supabase SQL editor, then run the workflow without dry run. Replace the investor id, portfolio name and start date:

   ```sql
   insert into public.cams_syncs (owner_id, investor, portfolio_id, from_date, to_date)
   select p.owner_id, 'a1', p.id, date '2025-01-01', (now() at time zone 'Asia/Kolkata')::date
   from public.portfolios p where p.name = 'Portfolio name' and p.is_active
   on conflict (owner_id, investor) do update
     set portfolio_id = excluded.portfolio_id, from_date = excluded.from_date, to_date = excluded.to_date,
         request_id = gen_random_uuid(), method = 'automatic', status = 'queued', message = null, started_at = now(),
         requested_at = null, preview = null;
   ```
6. Check the result. Holdings do not change until the preview is imported.

   ```sql
   select investor, status, message, jsonb_array_length(preview -> 'holdings') as funds,
          jsonb_array_length(preview -> 'transactions') as transactions
   from public.cams_syncs;
   ```

7. For the app: Cloudflare › Workers & Pages › `portfolio-tracker` › Settings › Variables and secrets (runtime): add `CAMS_INVESTORS` as **Text**: `[{"id":"a1","label":"Investor one"}]`. Use the same `id` values as the GitHub secret. `label` is what the app shows. Never put emails, PANs or passwords here. The Worker starts the job with the `GITHUB_TOKEN` and `GITHUB_REPO` already set for Run now.
8. Optional: set up the job on your own Linux server too ([setup](../scripts/tools/cams/README.md#syncs-queued-by-the-app)). Each request then chooses **Run on**: GitHub Actions or My server.
9. Open Mutual funds › ⋯ › **Sync from CAMS**, and compare the first preview for each investor with the CAMS PDF before importing. A statement queued by SQL in step 5 appears there too.

**CAMS sync failed:** the card on Mutual funds (`message` in `cams_syncs`) says why. If CAMS refuses the job, fill in the CAMS form yourself: choose **I'll request it myself** in Sync from CAMS, and the job only looks for the email. "Your server has not started the sync" means its cron job did not pick the sync up within 15 minutes: check its log, or sync again with GitHub Actions once 30 minutes have passed. "CAMS sync is not set up" means a Worker setting is missing or malformed; Workers Logs name it. If the menu has no Sync from CAMS, the Cloudflare variable is missing. "CAPTCHA or blocked access" means CAMS refused the GitHub runner: do not keep retrying, and choose **My server** under Run on for the next request ([setup](../scripts/tools/cams/README.md#syncs-queued-by-the-app)). "CAMS did not confirm the request" means the form was submitted once but its reply was not the expected one. The card quotes what CAMS showed, and so does a server's log; the public GitHub log does not. The sync ends there and does not look for an email. If the quoted text is really a success message, CAMS changed its wording: update `CAMS_CONFIRMATION_TEXT` (`{email}` marks your address), then sync again. `waiting` with "has not emailed the statement yet" needs only **Check again**, or Actions › CAMS › Run workflow (without dry run) if you do not want to wait 15 minutes. Neither of these submits again. If the email did arrive but the card still waits, the job skipped it because its PAN, period or password did not match; the card and the job's log say which.

## Rotate keys
Do one at a time and check the app or a job afterwards.

- **Supabase secret key** (if it may have leaked, at once): Project Settings › API Keys › create a new secret key › update the GitHub secret `SUPABASE_SERVICE_ROLE_KEY` › run Keep-alive to check it works › delete the old key.
- **Supabase publishable key:** create a new publishable key › update the Cloudflare build variable `NG_APP_SUPABASE_ANON_KEY` › Deployments › Retry the latest build › once the site works with it (open apps show the update banner), delete the old key.
- **Backup key:** `age-keygen` a new one into a new file, save it in your password manager, then update `BACKUP_AGE_RECIPIENT` in the GitHub secret and in `scripts/.env.prod`. Run Actions › Backup and check that the new file opens with the new key. Keep the old private key for as long as you keep backups made with it: they cannot be read without it.
- **Backup deploy key:** delete it in the backup repo › Settings › Deploy keys, then repeat the `ssh-keygen`, `deploy-key add`, `secret set` and `rm` steps in "Make the private repo" and run Backup once.
- **Gmail App Password:** Google Account › App passwords › revoke the old one and create a new one › Supabase › Authentication › Emails › SMTP Settings › paste it › send yourself a sign-in email.
- **Run now GitHub token (before it expires):** generate a new fine-grained token as in "Set up Run now" › Cloudflare › Worker › Variables and secrets › `GITHUB_TOKEN` › replace › press Run now once to check › delete the old token in GitHub.
- **SonarQube token (before it expires):** generate a new one as in "SonarQube" step 4, replace the GitHub secret `SONAR_TOKEN`, re-run CI, revoke the old token.

## Everyday tasks
- **Add a new fund:** Mutual Funds › Add fund, with its AMFI scheme code (amfiindia.com NAV pages or mfapi.in). Its NAV appears after the next NAV run (or run NAV by hand).
- **Add a stock:** Stocks › Add stock, with the NSE symbol (India) or ticker (US). Its price appears after the next Prices run.
- **A new month of card bills:** Credit cards › "Create this month's bills", then enter each amount when the statement arrives.
- **Install the app:** iPhone Safari › Share › Add to Home Screen; Android Chrome › menu › Install app. In the installed iPhone app sign in with the code from the email (the link opens Safari, which has separate storage).
- **After a deploy** allow a minute or two for Cloudflare to finish. Tap Refresh in the open app to check immediately. Choose Reload when the download finishes. The app also checks on startup, when you return and every 30 minutes while visible.
- **Sign-in email template** (after changing the template or Supabase project): Authentication › Emails › Magic link: subject `Your sign-in link`, body = `supabase/templates/magic_link.html`. Editing templates needs custom SMTP. The app accepts codes of any length Supabase sends (6 to 10 digits). A site deploy does not update the hosted email. Locally, restart the stack with `npm run db:stop` then `npm run db:start` in `web/` to reload the template.

- Renovate groups the Supabase CLI pins for CI, local scripts, tests and this runbook. If the CLI changes generated types, run `cd web && npm run gen:types` against the running local stack and review the diff in `src/app/core/db.types.ts` before merging.
- **Dependency updates (Renovate, Monday mornings IST):** merge each PR once CI is green. Majors wait on the Dependency Dashboard for approval. TypeScript minors and majors are not offered at all, because Angular's compiler accepts only the TypeScript minor it was built for (Angular 22: 6.0): when an Angular major's PR fails because it needs a newer TypeScript, bump TypeScript on that branch (`ng update` does both). A Renovate PR whose CI fails at `npm ci` with "package.json and package-lock.json … in sync" has a stale lockfile: ask Renovate to rebase it (tick its box on the PR), or run `npm install` on its branch and push.
- **Clean up GitHub Actions caches** (GitHub allows 10 GB per repo by default, then evicts the least recently used): `cd scripts && uv run --locked python -m tools.clean_caches` previews, and `--apply` deletes after a y/N question. It removes every cache outside `main` (open pull requests included), plus caches on `main` that a newer one of the same kind replaced or that nothing has read for 5 days (`--days` changes this). A run that misses a deleted cache is slower once and saves a new one. Needs the GitHub CLI signed in (`gh auth login`).
- **CI is slow or fails on time:** Playwright runs in two jobs at the same time: `integration` (Chrome at both sizes, 3 workers, with coverage for SonarQube) and `iphone` (WebKit, 2 workers, optimized build). Both prepare the database and browser with `.github/actions/e2e-stack`. The worker counts in `web/playwright.config.ts` assume the 4-core runner that public repos get; a private repo gets 2 cores. When a job fails, its traces are in the run's `playwright-report` or `playwright-report-iphone` artifact. A test that fails once and passes on its retry leaves a red annotation on a green job: the run passed, and the iPhone job keeps that trace too. Playwright's system libraries are apt packages installed on every run from cached downloads (about 30 s); after a runner image or Playwright update the first run downloads what changed from Ubuntu's mirror, which can take several minutes, and a Playwright upgrade also fetches new browsers. If the mirror is slow the setup step stops after 15 minutes (one once took 30): re-run the failed job. A test that fails with "Test timeout of 60000ms exceeded" at a different step on each attempt ran out of time on the slow runner rather than hanging.

## SonarQube
Code quality, security hotspots and coverage on SonarQube Cloud (Free plan: private code up to 50k lines; the whole repo, tests included, is about 28k). CI's integration job scans after pytest (`sonar-project.properties` at the repo root). Report only: results show on the dashboard and on PRs into main, and a failing quality gate (default "Sonar way", which looks at new code) never fails CI. Until the `SONAR_TOKEN` secret exists the scan steps are skipped.

Set up once:
1. sonarcloud.io › Log in with GitHub › create an organization from your GitHub account (Free plan) › Analyze new project › `portfolio-tracker`. Install the SonarQube Cloud GitHub app on this repository only when asked (it adds the PR comments).
2. Check the keys in Administration › Project information match `sonar-project.properties` (`sonar.organization` and `sonar.projectKey`); if not, change the file.
3. Administration › Analysis Method › turn **Automatic Analysis off** (CI does the scan; with both on, the CI scan fails).
4. My Account › Security › generate a token (type: project analysis, for this project, with an expiry) › GitHub › Settings › Secrets and variables › Actions › New secret `SONAR_TOKEN`.
5. Push, or re-run CI: the "SonarQube" step uploads the analysis; the dashboard fills a minute later.

Notes:
- New code is the last 30 days (Administration › New Code, set 10 Nov 2026). The quality gate wants 80% coverage on it.
- Coverage, merged by Sonar from three reports: the app's unit tests (`npm run test:sonar`, lcov of all of `src/app`; `npm run test:coverage` still gates `core/calc` at 90%), the Playwright run in Chromium (`E2E_COVERAGE=1 npm run e2e` writes `web/coverage/e2e/lcov.info`; the pages and data services are covered mostly here) and pytest (`pytest --cov --cov-report=xml` in `scripts/`). About 82% in all on 10 Nov 2026. The E2E report under-counts TypeScript class fields (the converter cannot parse TypeScript, so those lines show as uncovered unless a unit test runs them): the real figure is higher. The Worker and `web/scripts` are analysed but excluded from coverage.
- SonarCloud's current analysis scope includes the whole project by default. Do not set `sonar.sources`, `sonar.tests` or `sonar.test.inclusions`; they have no effect in the new scope UX. Use `sonar.exclusions` only for generated or intentionally excluded files. Sonar may report that its PL/SQL Data Dictionary is missing; this project uses PostgreSQL, so that Oracle PL/SQL analyzer warning and its listed rules do not apply.
- SQL-only changes run CI so new migrations receive the same Supabase checks and Sonar analysis. Sonar remains report-only: inspect its result for new migration issues. Existing findings in applied migrations must not be fixed by editing those files; mark the historical issues Accepted with a note that the migration is immutable. Use False positive only when the rule genuinely does not apply.
- For new PostgreSQL migrations, avoid raw newlines inside dynamic SQL string literals, use `AS` for column aliases, and review repeated-literal findings for safe simplifications. Do not exclude all migrations from Sonar: future migration issues should remain visible.
- The reliability findings and the security findings (including plain-http Supabase URLs, restore paths, backtracking regex, and the 17 Nov 2026 `run_prod` command-argument taint finding) were fixed in code (any remaining: Accept with a note); keep new code clean (AGENTS.md has the E2E rule against fixed waits).
- GitHub Actions runs `uv sync --locked` with wheel-only installs. Renovate tracks `scripts/pyproject.toml` and `scripts/uv.lock`. Regular jobs use `--no-dev`, CAMS adds `--group cams`, and CI includes the default test dependencies. CI avoids npm lifecycle scripts, invokes the local Playwright executable, and checks the downloaded Supabase CLI against its release checksum.
- A new page or service needs tests to keep the gate green: E2E for the page (as every page has), unit tests for logic that E2E does not reach.
- If the scan fails (Sonar outage, expired token) CI stays green and the step shows a warning; renew the token as in step 4.
- To stop: delete the `SONAR_TOKEN` secret (the steps skip), then delete the project in SonarQube Cloud.

## Checks
- **Local browser tests.** Run one `npm run e2e` at a time from `web/`. Separate runs can reset the same test users and stop the shared server on port 4300. The suite runs tests in parallel internally, with up to three WebKit workers on macOS. Playwright starts Angular with live reload disabled. For a shorter pass, use `npm run e2e -- --project=desktop` or pass a spec path.
- **Repeat full runs.** To keep the optimized local server warm, run `npm run start:local -- --live-reload=false --build-target=portfolio-tracker:build:local,e2e` in a separate terminal in `web/`. Run `npm run e2e` in another terminal. Stop the server before using `E2E_COVERAGE=1` so Playwright starts the development build with source maps.
- **Test timing.** Local Playwright pages shorten CSS transitions and animations. The equity sale restores normal timing for notification dismissal and menu positioning. CI uses normal motion throughout. Feature tests reuse the worker's real holdings login in fresh browser contexts. Authentication tests perform their own sign-ins.
- **Security checklist:** `docs/SECURITY.md` › Checklist.
- **RLS on production (optional):** creates and deletes two throwaway `pytest-…@example.com` users; your rows are never read or changed. Run only `test_rls.py` against production, never the whole suite (the job tests write market data):
  ```
  cd scripts
  read -s "SRK?Supabase secret key: "; echo
  TEST_SUPABASE_URL=https://<project>.supabase.co TEST_SUPABASE_ANON_KEY=<publishable key> \
    TEST_SUPABASE_SERVICE_ROLE_KEY="$SRK" .venv/bin/pytest tests/test_rls.py; unset SRK
  ```
