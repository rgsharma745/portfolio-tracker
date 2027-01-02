# Security requirements

This app holds personal financial data. Treat security as a feature.

## Access control
- Supabase Auth: public sign-up **disabled**. One owner user, created manually.
- Optional but recommended: enable MFA (TOTP) for the owner in Supabase Auth.
- Optional extra layer: Cloudflare Access (free) in front of the site.
- Owner tables use RLS policies scoped to `owner_id = auth.uid()`. Direct-write tables also check the owner on inserted and updated rows. Read-only ledger tables use select policies and dedicated write functions.
- Shared market-data tables use RLS and hold no personal data. `stock_price_latest`, `fx_latest` and `nps_nav_latest` let `authenticated` read and write manual overrides (`is_manual = true`). `mf_nav_latest` and `job_runs` are read-only for `authenticated` under migration `0003`. `fa_prices` and `fa_rates` are read-only for `authenticated` too (`0049`). The service role writes job results and has exclusive execute access to the quote `upsert_*` functions, which respect manual overrides.
- `job_triggers` (Run now lock): RLS enabled; `authenticated` may only **select**. Signed-in users can write only through `claim_job_trigger` (`security definer`, fixed 30-minute lock, allowlisted job names, requires `auth.uid()`). Migration `0023` revokes their access to `release_job_trigger`.
- `rls_auto_enable()` (created by Supabase's Automatic RLS setting, not by the migrations): EXECUTE revoked from public, anon and authenticated (`0003`), so it is not callable through `/rest/v1/rpc`.
- Migration `0024` pins the remaining `security definer` functions to an empty search path and qualifies their table names.
- Owner policies compare `owner_id` with `(select auth.uid())`, so Postgres evaluates it once per query instead of once per row (migration `0041`). New policies use the same form.
- Security Advisor warnings that remain on purpose:
  - `rls_policy_always_true` (`authenticated_all`) on `stock_price_latest`, `fx_latest` and `nps_nav_latest`: manual overrides of shared market data. `anon` has no access.
  - `authenticated_security_definer_function_executable` on the write functions below. Each runs as `security definer` so its tables can stay read-only for `authenticated`. Each checks `auth.uid()`, limits its writes to the caller's rows and uses an empty `search_path`:
    - `claim_job_trigger`: the Run now lock (fixed 30-minute lock, allowlisted job names).
    - `request_cams_sync`, `await_cams_statement`, `check_cams_sync`: queue, await or recheck the caller's own CAMS sync (30-minute lock between requests to CAMS, 15 minutes while one is in progress; active portfolio the caller owns).
    - `import_cams_sync`: writes only the preview stored for the caller's own sync, into its active portfolio.
    - `save_equity_sale`, `delete_equity_sale`: lock the caller's portfolio through `lock_equity_portfolio` before writing.
    - `write_foreign_ledger`, `write_foreign_holding_adjustment`: require an active portfolio the caller owns. `write_foreign_ledger` writes only to the two ledger tables in its allowlist.
  - `auth_leaked_password_protection`: does not apply because sign-in uses email codes, not passwords.
- When a new `security definer` function is granted to `authenticated`, add it to this list or revoke the grant.
- Migrations specify privileges per table and function. Grants control which operations a role can perform, and RLS controls the rows it can access.
- `foreign_companies` holds the owner's Schedule FA details under an owner policy for select, insert, update and delete.
- Portfolios are labels under one owner login. Every portfolio belongs to that owner.
- Employee equity sale tables are readable under owner RLS. Sale RPCs verify the caller and lock the owned portfolio before committing sale and allocation writes together. Other ledger writes use RLS and the same portfolio lock. Composite foreign keys enforce ownership and portfolio consistency. The ledger export uses caller permissions.
- `stock_trades` uses an owner policy for select, insert, update and delete, and a composite foreign key ties each trade to a portfolio of the same owner. `stock_symbol_map` has the same owner policy and belongs to the login, not a portfolio.
- The client can read `foreign_wallet_movements`, `foreign_trades`, `foreign_holdings` and `foreign_holding_adjustments` under owner RLS. `write_foreign_ledger` and `write_foreign_holding_adjustment` check the signed-in owner and lock the active portfolio before writing. Direct execution of the reconciliation and legacy-adjustment normalization functions is reserved for the service role. [Foreign equity data model](DATA_MODEL.md#foreign-equity)
- Views use `security_invoker = true` so they respect the caller's RLS.
- Never expose the `service_role` key to the browser.

ESPP wallets, offerings, wallet entries and purchases use owner RLS. Composite references tie activity to the correct wallet and portfolio. Wallet mutations use the same portfolio lock as sales. Bulk restoration of ESPP activity is granted only to the service role.

## Before enabling a second production owner

Review the [ownership model](DATA_MODEL.md#ownership-and-access). Owner RLS governs row access. Single-column foreign keys between owner tables leave the same-owner relationship unenforced by the constraint. Before enabling another owner, check existing relationships for ownership mismatches, add and validate owner-scoped foreign keys, and test that one owner cannot attach rows to another owner's records.

Define who can write shared stock prices, FX rates and NPS NAVs before adding another owner. The current authenticated write policies let the single owner set manual overrides that apply across all portfolios.

## Supabase project settings (set when creating the project; keep `supabase/config.toml` in sync)
- Data API: **enabled** (the app and the jobs use it).
- Automatically expose new tables: **off**. New tables get no privileges until a migration grants them (`auto_expose_new_tables = false` locally).
- Automatic RLS: **on** (event trigger enables RLS on new public tables as a safety net).
- Auth: email provider on (magic link), "Allow new users to sign up" **off** (`enable_signup = false` locally), Site URL and redirect URLs limited to localhost and the production domain.
- GitHub integration: not connected. Migrations are applied manually after review.

## Sign-in behaviour
- Magic link only; the app never creates users (`shouldCreateUser: false`) and has no sign-up link.
- The login page shows the same "Check your email" message whether or not the address is registered, so it does not reveal which emails exist.
- PKCE flow: the one-time code in the link only works in the browser that requested it, and it is removed from the URL after use.
- Sign-out revokes all of the owner's sessions.
- Sign-out also empties the data services' in-memory rows. A load still in flight when the owner signs out is discarded rather than shown.

## App lock
- Optional and per browser (`core/auth/app-lock.service.ts`). Protects an unlocked, unattended device from someone picking it up. It is a screen lock, not a second authentication factor: RLS and the Supabase session remain the authorization layer.
- **Limits:** the Supabase session stays in localStorage, unencrypted, while locked. Someone with developer tools or access to the browser profile can read it, or delete `pt.lock` to remove the lock and stay signed in. Device encryption and the device passcode cover that case. The [decisions log](ARCHITECTURE.md#decisions-log) records the alternatives.
- The PIN is stored only as a salted PBKDF2-SHA-256 hash (600,000 iterations) in localStorage and is never sent anywhere. A 6-digit PIN can still be guessed offline from the hash, so do not reuse a bank or phone PIN.
- Wrong PINs are counted before each check and survive a reload. The fifth in a row signs out and removes the lock. If that sign-out cannot reach the server, the app stays locked.
- Face ID and fingerprint use WebAuthn with user verification required. Biometric data never reaches the app. The result is checked in the browser only, with no server signature check, so `PlatformVerifier` must never be used to sign in or authorize a request.
- On a locked start the route guard waits, so no portfolio data is requested until the app is unlocked. When the lock starts in an open app, the loaded data stays in memory behind the lock screen.

## Secrets
- Frontend gets only the project URL and the anon key (safe by design when RLS is correct).
- The service role key, backup recipient and backup deploy key live in GitHub Actions Secrets (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `BACKUP_AGE_RECIPIENT`, `BACKUP_DEPLOY_KEY`) and in git-ignored local files (`.env`, `scripts/.env.prod`). The jobs do not need the owner's UUID: they read the owner's rows with the service role and keep each row's `owner_id`.
- The local CAS importer reads the service-role key from `scripts/.env.prod` or the process environment; the PDF is parsed on the owner's machine and is never uploaded. Preview output includes the target host, selected portfolio and its folios, fund position names, closing units and cost, plus row counts; it does not print individual transactions, the PDF password or credentials. The importer includes zero-unit positions, saves stamp duty on its purchase, and skips STT and miscellaneous rows. The database prevents a transaction upsert from moving it to another portfolio. Writes require `--apply` plus an interactive `IMPORT` confirmation, and statement contents are never recorded in `job_runs` or logs.
- The Linux CAMS automation uses a separate mode-600 environment file and a private state directory for the browser profile, traces and temporary PDFs. Supabase receives only parsed rows. Gmail is labeled after successful writes. Browser traces end before personal values are typed and input fields are masked in screenshots. See the [CAMS server setup](../scripts/tools/cams/README.md).
- **Connections** (Settings › Connections, `kite_accounts` and `cams_investors`): API secrets, PANs, PDF passwords and Gmail app passwords are encrypted in Supabase Vault. They are write-only for the app: `save_kite_account` and `save_cams_investor` store them, and no function returns them to a signed-in user. The tables hold the portfolio, emails, the Kite API key and Vault ids; the owner can read and delete rows, and changes go through the functions. Deleting a row, or its portfolio, deletes its secrets. `kite_session_checksum` signs a Kite login inside the database, so the API secret never leaves it. `cams_job_settings` returns the CAMS passwords to the service role only.
- The service role key therefore also unlocks the CAMS passwords. If it may have leaked, rotate it and revoke the Gmail app passwords. Backups and the JSON export leave both tables out, and `indmoney_accounts` too.
- This repository is public, so its Actions logs and artifacts are too: the job prints step names, investor positions ("investor 1") and counts only, registers every value for masking, and never uploads PDFs, screenshots or traces. They are deleted with the runner. The job handles only portfolios that have a CAMS connection. A Gmail app password opens the whole mailbox, so revoke it in the Google account if it may have leaked. To limit what it can reach, forward only the CAMS emails to a separate Gmail account and use that account's app password. `cams-cleanup.yml` deletes each successful CAMS run and its logs right after it ends, with a job token limited to `actions: write`; failed and cancelled runs stay until deleted by hand.
- The CAMS Worker routes check the caller's Supabase session first and hold no CAMS secrets: the queue functions run with the caller's own token and check that the portfolio is the caller's and has a CAMS connection. The browser sends no holdings: importing passes only the sync and request ids.
- `cams_syncs` is read-only for the signed-in owner. Writes go through `request_cams_sync`, `await_cams_statement`, `check_cams_sync` and `import_cams_sync` (security definer, each checks `auth.uid()`) or the service role.
- Job logs and `job_runs` messages hold counts, codes and symbols only, never keys or row contents. The backup is encrypted in memory before it is written, so no plaintext copy exists on the runner's disk or in the backup repo.
- The Run now Worker holds `GITHUB_TOKEN`: a **fine-grained** personal access token for this repository only, with **Actions: read and write** and nothing else, and an expiry date. It is a Cloudflare Worker secret (never in `web/src`, `.env` or git). The worst a stolen token can do is start or cancel workflow runs; it cannot read code or secrets. The Worker has no Supabase service role key: it calls the database with the caller's own token, so an anonymous or forged request is refused by PostgREST before anything is dispatched. Each job can be dispatched at most once per 30 minutes, which caps any abuse of a stolen session. The Worker logs status codes only.
- The Kite Worker routes read the portfolio's API key with the caller's own token and get each login's checksum from the database. Every route first checks the caller's Supabase session with Supabase Auth, so an anonymous request cannot start a login or exchange a token. A Kite request token is single-use and expires within minutes. The Worker exchanges it, reads holdings, and immediately invalidates the access token (`DELETE /session/token`). Nothing is stored. The login carries a random `state` that the callback compares with the value stored in the browser before calling the Worker. That value works once and for 15 minutes; it is kept per browser, not per tab, so a login from the installed app can finish in another window. The callback removes the token from the address bar and history. The app only navigates to `https://kite.zerodha.com/connect/login` (or its own `/stocks/kite-callback`), so a tampered response cannot redirect elsewhere. The Worker logs status codes and Kite error types only, never tokens, keys or holdings. Holdings are written by the owner's browser through `import_indian_stocks`, under RLS, after the owner reviews the preview. Signing out drops holdings still waiting for the preview.
- The INDmoney Worker routes check the caller's Supabase session first, then pass on what the owner entered: an MPIN and a one-time authenticator code, exchanged for an access token, or a pasted token. These travel in the request body, never in a URL, and are not saved by the browser, the Worker or the database: the dialog clears the code after each try, the MPIN once signed in, and everything when it closes. Only the Client ID is saved (`indmoney_accounts`, owner-only RLS); it names the account and cannot sign in alone. The Worker can call only INDmoney's sign-in route and its profile, portfolio and wallet GET routes, does not follow redirects, and disables caching. It returns the last four digits of the account number and logs status codes only. The token itself may allow more than reading at INDmoney, so treat it like a password. It expires at 7:00 AM IST the next day, and generating a new one replaces it. A sign-in is sent once and never retried, because INDmoney locks the account after repeated wrong tries. The app never asks for the authenticator's setup key, which would let it sign in without the owner.
- SonarQube Cloud (code analysis, report only) receives the source code and coverage reports from CI, never data: the integration job runs against the throwaway local stack, and `SONAR_TOKEN` (GitHub secret) can only submit analyses for this project. Workflows from forks get no secrets, so the scan skips there.
- Rotate keys if ever leaked. Run a secret scanner (gitleaks) in CI. Every `npm run build`, Cloudflare's included, fails if the output contains a Supabase secret key.
- The Supabase CLI and `age` binaries used by workflows are pinned by version and by a SHA-256 kept in this repo (`.github/`). Renovate updates both together.

## Web hardening (Cloudflare `_headers`, served by Workers static assets)
`npm run build` writes `_headers` into the build output (`web/scripts/write-headers.mjs`), filling in the Supabase origin from `NG_APP_SUPABASE_URL`:
```
/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  X-Frame-Options: DENY
  X-Robots-Tag: noindex, nofollow
  Permissions-Policy: camera=(), microphone=(), geolocation=()
  Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self' https://YOUR-PROJECT.supabase.co; manifest-src 'self'; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
```
The `_headers` file covers static assets only. The Worker sets its own headers on `/api` responses (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, JSON only). The app calls `/api` on its own origin, so `connect-src 'self'` already allows it.
`style-src 'unsafe-inline'` is needed because Optimus UI writes its theme into `<style>` tags. The production build does not inline critical CSS: that feature adds an inline script, which `script-src 'self'` blocks (the page would load unstyled).
Adjust the CSP if Angular or Optimus UI needs additional sources, but never use `unsafe-eval` and never allow `*` for `script-src`.
Add `<meta name="robots" content="noindex,nofollow">` and a `robots.txt` that disallows all.

## Data handling
- The service worker must never cache Supabase API responses. `ngsw-config.json` has asset groups only (the app's own files) and no data groups, so every Supabase request goes to the network. Privacy mode only masks the screen; it is not access control.
- No analytics or third-party trackers.
- The market-data jobs stop reading a response at 32 MB (`scripts/lib/http.py`), so a broken or hostile source cannot exhaust the runner's memory.
- No financial values in URLs, logs or error reports.
- Backups are encrypted with `age` before leaving GitHub runners; keep the private key offline (password manager).
- Encrypted backups are committed to the private repo `portfolio-tracker-backups`, never to this public repo or its artifacts. The GitHub secret `BACKUP_DEPLOY_KEY` is an SSH deploy key that can write to that repo only, and the workflow runs only if GitHub confirms that the repo is not publicly visible; an API error stops it too. Git history keeps every backup, so a leaked age private key exposes all backups made with it.

## Checklist (tick before go-live)
Production checked 5 Nov 2026 from outside with the public anon key only (read-only probe: auth settings, an anonymous read of every table and view, an anonymous call to `upsert_fx_rate`).
- [x] Sign-up disabled (`/auth/v1/settings`: `disable_signup: true`; only the email provider is on; anonymous and phone sign-in off)
- [x] Only one user exists (owner confirmed in Supabase › Authentication › Users, 5 Nov 2026)
- [x] RLS enabled on every table, verified by `scripts/tests/test_rls.py` (CI and the local stack, same migrations). Optional on production: see RUNBOOK "Check RLS on production"
- [x] An unauthenticated request to every table returns no data (production: all 13 tables and 3 views that existed on 5 Nov 2026 answer 401 `permission denied`)
- [x] anon has no table privileges (production: `42501 permission denied` for every table and view, and the OpenAPI listing is refused, so nothing is exposed to anon)
- [x] "Automatically expose new tables" is off (owner confirmed in Supabase › Project Settings › Data API)
- [x] anon and authenticated roles cannot execute the `upsert_*` functions (production: anon gets `permission denied for function upsert_fx_rate`; authenticated is covered by `test_upserts.py`)
- [x] Service role key absent from `web/` and from the build output (no `sb_secret_`, `service_role` or service JWT in `dist/` or tracked `web/` files; `set-env.mjs` refuses one)
- [x] Security headers present on the live site (curl, 5 Nov 2026: CSP, HSTS, X-Frame-Options DENY, nosniff, no-referrer, Permissions-Policy, X-Robots-Tag; no Cloudflare-injected scripts; `ngsw.json` no-cache)
- [x] Auth redirect URLs limited to the production domain and localhost (owner confirmed in Supabase › Authentication › URL Configuration)
- [x] MFA enabled for the owner (Supabase account, 5 Nov 2026)
- [x] Backup restore tested once (restore tool tested on the local stack with encrypted backups in `test_restore.py`; the owner rehearsed with a real backup on 27 Dec 2026, docs/RUNBOOK.md › Rehearse a restore)
- [x] Renovate enabled for npm, Python (uv) and GitHub Actions (`renovate.json`; the app is installed and has opened its Dependency Dashboard)
