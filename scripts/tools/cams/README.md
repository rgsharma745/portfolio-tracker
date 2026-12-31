# CAMS CAS import on Linux

Two commands share the same rules for requesting a statement and finding its email:

| | `python -m tools.cams` | `python -m tools.cams.sync` |
| --- | --- | --- |
| Started by | You or cron | A request queued in the app ([below](#syncs-queued-by-the-app)) |
| Investors | Settings › Connections in the app, or the older settings while none is saved there | The same |
| Other settings | A mode-600 file, `--env` | The process environment |
| Portfolio | Server import portfolio in Settings › Connections, or `CAMS_PORTFOLIO` | Chosen in the app |
| Result | Writes holdings directly | Stores a preview to review and import |

The rest of this page up to that section is about the first command. Run one instance per server. The job requests a Detailed statement with zero-balance folios, parses the PDF locally with the existing CAMS importer, and reconciles mutual-fund holdings in Supabase.

## Setup

1. Create a dedicated unprivileged Linux account with access to the checkout and a private state directory. These examples use `/opt/portfolio-tracker` and `/var/lib/portfolio-cams`.
2. Install uv, Python 3.15, logrotate and a local mail transport for cron. From the checkout, create the environment and install the server dependencies.

   ```sh
   cd /opt/portfolio-tracker/scripts
   uv sync --locked --no-dev --group cams
   ```

3. Choose a browser and use the matching `CAMS_BROWSER` setting in `.env.cams`. For a small server, try `chromium-headless`. The headed options require Xvfb and xauth on a server without a display.

   | Setting | Browser to install |
   | --- | --- |
   | `CAMS_BROWSER=chromium-headless` | Playwright Chromium Headless Shell, no display required |
   | `CAMS_BROWSER=chrome` (default) | Google Chrome Stable, installed separately on Linux x86-64 |
   | `CAMS_BROWSER=chromium` | Playwright Chromium, supported on Linux x86-64 and ARM64 |

   To use Playwright Chromium, choose either Chromium setting and run this from `scripts/` as the account that will run cron. It installs both variants.

   ```sh
   .venv/bin/python -m playwright install --with-deps chromium
   ```

   For headless mode, omit `xvfb-run -a` (including its path) from the examples and cron below. After setup, test with `.venv/bin/python -m tools.cams request --dry-run`. To switch back manually, set `CAMS_BROWSER=chromium` and restore the Xvfb prefix.

   Each launch has a 30-second timeout. Transient startup failures get one retry after two seconds. Missing executables, libraries or displays fail immediately. The log separates startup from the page load. The page load and each step on the form have 60 seconds, because a small server can be slow to draw the page. The job never retries navigation or submission.

4. As the cron user, install the example as a mode-600 file and fill it in. Own the state directory with mode 700. Keep it outside the checkout.

   With `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` set, the command reads the investors saved in Settings › Connections, and the file needs no email, PAN, password, portfolio or confirmation text. Choose a **Server import portfolio** for each investor. The investor settings described next apply only while nothing is saved in the app. An investor's ID there must match the older one, or a statement already awaited under the old ID (`default` for the single-investor settings) is not found.

   Set `CAMS_PORTFOLIO` to the portfolio ID or its exact active name. Use the ID when more than one account has an active portfolio with that name. `CAMS_PAN` is optional. Set it if the email has folios under several PANs, because everything is imported into one portfolio. For several investors, set `CAMS_INVESTORS` instead of the `CAMS_EMAIL`, `CAMS_PAN`, `CAMS_PDF_PASSWORD`, `CAMS_PORTFOLIO` and `GMAIL_*` settings: the same JSON list as the app's sync ([format](../../../docs/RUNBOOK.md#set-up-the-cams-sync-job)), with a `portfolio` name or ID added to each entry. `--investor ID` then limits a command to one of them. Set `CAMS_CONFIRMATION_TEXT` to the full success message displayed by CAMS after a manual request. Use `{email}` for the registered address and `{reference}` for the request reference, as shown in the example.

   ```sh
   install -m 600 tools/cams/.env.example .env.cams
   ```

5. For Gmail IMAP, supply a Google app password and ensure the All Mail folder is exposed over IMAP. If app passwords are unavailable, enable the Gmail API on your Google Cloud project, create a Desktop OAuth client and obtain an offline refresh token for the mailbox with the `https://www.googleapis.com/auth/gmail.modify` scope. Use your own Google Cloud client ID and secret in the OAuth Playground, or Google's desktop authorization flow. The CLI uses the refresh token to get access tokens. Google expires many external testing-mode refresh tokens after seven days, so configure the consent screen for the intended long-running account.

   See [Google app passwords](https://support.google.com/accounts/answer/185833) and [Google OAuth for desktop apps](https://developers.google.com/identity/protocols/oauth2/native-app).

6. From `scripts/`, smoke-test your configuration before scheduling it.

   ```sh
   xvfb-run -a .venv/bin/python -m tools.cams request --dry-run
   .venv/bin/python -m tools.cams fetch --dry-run
   xvfb-run -a .venv/bin/python -m tools.cams run --timeout 1800
   ```

Set `CAMS_SLOW_MO_MS=500` in your local environment file to slow down visible Chrome actions. The default is zero, and form readiness still uses element conditions.

Pass `--env /absolute/path/to/.env.cams` before the subcommand to use another environment file. Use `--from-date YYYY-MM-DD` and `--to-date YYYY-MM-DD` on `request` or `run` to override the dates. `fetch` looks only for the statement of a request made by this command, delivered after that request. To import any other statement, use `tools.import_cas`. Dry-run fetch validates the awaited PDF, writes nothing to Supabase and leaves Gmail labels untouched.

## Progress logs

Every command prints timestamped progress to standard output. Fetch logs show Gmail checks, PDF validation, database write counts, and when an email is labeled processed. An upsert count includes transactions the importer already knows about. Dry-run fetches stop after validation. Logs omit statement details, mailbox addresses, download URLs and credentials.

## Cron and log rotation

Create the log as the cron user with mode 600 before installing the crontab. The schedules below are interpreted in the server's timezone. Replace the alert address and verify your mail transport with a test cron job before relying on it. Standard output goes to the log and cron mails standard error to `MAILTO`.

```cron
MAILTO=investor@example.com
15 6 1 * * cd /opt/portfolio-tracker/scripts && /usr/bin/xvfb-run -a .venv/bin/python -m tools.cams request >> /var/lib/portfolio-cams/cron.log
30 7 * * * cd /opt/portfolio-tracker/scripts && .venv/bin/python -m tools.cams fetch >> /var/lib/portfolio-cams/cron.log
```

Add this stanza to `/etc/logrotate.d/portfolio-cams`, replacing the user and group with the service account.

```
/var/lib/portfolio-cams/cron.log {
    su portfolio-cams portfolio-cams
    daily
    rotate 14
    compress
    delaycompress
    missingok
    notifempty
    create 0600 portfolio-cams portfolio-cams
}
```

## Linux startup checks

Run the two dry runs from setup step 6 as the same user as cron. If your settings are elsewhere, pass `--env` with their absolute path before the subcommand.

If you see `Browser executable unavailable for CAMS_BROWSER=chrome` after running `playwright install --with-deps chromium`, the installed browser is Chromium. Set `CAMS_BROWSER=chromium` in the configuration file used by the command and repeat the request dry-run. Run the Chromium installation and the dry-run as the same user so Playwright can find its browser.

If the request reports a missing X display, use `xvfb-run -a` as shown above. If it reports missing browser libraries, run `.venv/bin/python -m playwright install-deps chromium` on Linux. If both commands fail before reaching Chrome or Gmail, check that the configuration file is readable and that the cron user can write to `CAMS_STATE_DIR`.

## Retries and failures

- A local lock covers requests, fetches and polling. `run` tests the Gmail sign-in before asking CAMS; `request` never opens Gmail. Both record a pending attempt before clicking Submit. If CAMS does not confirm, or the browser fails, the command prints why and the attempt ends: no email is awaited and nothing is sent again until you ask.
- Leaving the email field makes CAMS issue a session ID that the request must carry. The job waits for it, and stops without submitting if CAMS does not answer or clears the form.
- While a statement is awaited, `request` and `run` do not ask CAMS again. `run` checks Gmail for it, for 10 minutes unless you pass `--timeout`. The wait between checks starts at `--poll-interval` (60 seconds) and doubles. If it has not come by then, use `fetch` later. After two days, `fetch` looks once more, reports a failure and ends the attempt.
- An email is skipped, with the reason in the log, if it is older than the request, cannot be read, covers another period, prints a PAN other than the configured one, or covers more than one PAN. Waiting continues.
- Gmail receives the `cams-cas-imported` label only after all Supabase writes succeed. The existing importer commits writes in batches. If a write fails partway through, the next fetch can replay the same transactions and finish reconciling. Overlapping statements use stable transaction keys and retain genuine identical entries. Once imported by this automation, holdings are protected from older closing balances by the locally stored statement dates in `state.json`. Start with a current CAS if the database already contains newer manually imported data. Keep scheduled writes and manual imports from running simultaneously.
- With several investors, one investor's failure does not stop the others. The command then exits with an error.
- The private state directory contains temporary PDFs, the dedicated browser profile and diagnostic artifacts. Temporary PDFs are removed immediately after parsing, and an interrupted extraction is cleaned up on the next command. On browser errors, the screenshot masks form input fields and the trace ends before credential entry. Failure artifacts expire after seven days and the profile is removed after seven idle days. Keep diagnostics private.
- If CAMS shows a verification challenge or blocks access, the command exits with a cron alert. The standard reCAPTCHA badge can be present while the form is usable. Review the site and the pending request before running it again.

## Syncs queued by the app

`python -m tools.cams.sync` is a separate command from the CLI above. It works through `cams_syncs`, supports several investors, and stores a preview for review instead of writing holdings. Each request in the app chooses **Run on**: GitHub Actions ([setup](../../../docs/RUNBOOK.md#set-up-the-cams-sync-job)) or My server. Both can be set up together: outside GitHub Actions the command works only on syncs sent to the server.

To set it up on this server, put these in a mode-600 file: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `CAMS_BROWSER` and `CAMS_STATE_DIR` (a private directory that keeps the browser profile between runs). The investors come from Settings › Connections. While none is saved there, it also needs the older `CAMS_OWNER_ID`, `CAMS_INVESTORS` and `CAMS_CONFIRMATION_TEXT`. It reads the process environment, not `.env.cams`. Quote any JSON in single quotes so the shell can load the file:

```cron
* * * * * cd /opt/portfolio-tracker/scripts && set -a && . /var/lib/portfolio-cams/sync.env && set +a && /usr/bin/flock -n /var/lib/portfolio-cams/sync.lock /usr/bin/xvfb-run -a .venv/bin/python -m tools.cams.sync >> /var/lib/portfolio-cams/sync.log
```

For a statement the owner requests by hand (**I'll request it myself** in the app), the job only checks Gmail and never opens the CAMS site.

Then choose **My server** under Run on in Sync from CAMS. The card on Mutual funds says if the server has not picked up a sync after 15 minutes: check `sync.log` and the crontab.

Cron starts the job every minute to pick up new requests, but Gmail is checked less and less often while an email is awaited: about 1, 2, 4, 8 and 16 minutes apart, then every 30 minutes. `--poll-interval` sets the first wait in seconds (60 by default). The waits are kept in `gmail-checks.json` in `CAMS_STATE_DIR`, so they carry on across cron runs; without that directory every run starts over. **Check again** in the app makes the server look within about a minute and starts the waits over. GitHub runs start over each time and always look once more before they end.

Do not schedule the CLI's `fetch` for the same mailbox: it would import the statement directly and label the email before the sync reads it.
