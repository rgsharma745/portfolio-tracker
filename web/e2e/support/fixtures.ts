import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import {
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  test as base,
  expect,
  request,
  type TestInfo,
} from '@playwright/test';
import { coverageOptions, E2E_COVERAGE } from './coverage';
import { localSupabase } from './local-supabase';

export { expect };

export async function expectRequiredLabels(dialog: Locator, ids: string[]) {
  await expect(dialog).toBeVisible();
  const marked = await dialog
    .locator('label')
    .evaluateAll((labels) =>
      labels
        .filter((label) => getComputedStyle(label, '::after').content.includes('*'))
        .map((label) => label.getAttribute('for')),
    );
  expect(marked).toEqual(ids);
}

/**
 * Specs run in parallel workers, and each worker has its own users: Playwright sets
 * TEST_PARALLEL_INDEX (0 to workers - 1) in every worker, so two specs running side by side
 * never seed or read each other's portfolios, settings or sign-in emails.
 */
const SLOT = process.env['TEST_PARALLEL_INDEX'] ?? '0';
const slotEmail = (name: string) => `e2e-${name}-${SLOT}@example.com`;

export const OWNER_EMAIL = slotEmail('owner');
export const SIGNOUT_EMAIL = slotEmail('signout');
export const LOCK_EMAIL = slotEmail('lock');
export const WELCOME_EMAIL = slotEmail('welcome');
export const SETTINGS_EMAIL = slotEmail('settings');
export const HOLDINGS_EMAIL = slotEmail('holdings');
export const PORTFOLIOS = ['Me', 'Wife'];

/**
 * Every spec imports `test` from here. Tests start signed in as this worker's owner (with
 * the portfolios Me and Wife), unless the spec opts out with
 * `test.use({ storageState: { cookies: [], origins: [] } })`.
 */
export const test = base.extend<object, { ownerState: string }>({
  storageState: ({ ownerState }, use) => use(ownerState),
  // With E2E_COVERAGE=1, records the app code each test runs (Chromium only; coverage.ts).
  page: async ({ page, browserName }, use) => {
    // Short transitions still fire end events used by dialogs, overlays and focus handling.
    if (!process.env['CI']) {
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.id = 'e2e-short-motion';
          style.textContent = `
            * {
              transition-duration: 1ms !important;
              animation-duration: 1ms !important;
            }
          `;
          document.head.append(style);
        });
      });
    }
    // No test may reach Zerodha or INDmoney, start the CAMS GitHub workflow or contact CAMS, also not through
    // a local `wrangler dev`. A spec that syncs adds its own route, which wins over these.
    for (const api of ['kite', 'cams', 'indmoney']) {
      await page.route(`**/api/${api}/**`, (route) =>
        route.fulfill({ status: 503, json: { status: 'error', message: 'Not stubbed in E2E' } }),
      );
    }
    const record = E2E_COVERAGE && browserName === 'chromium';
    if (record) await page.coverage.startJSCoverage({ resetOnNavigation: false });
    await use(page);
    if (record) {
      const entries = await page.coverage.stopJSCoverage();
      // Viewport-specific skips can finish before the page runs any scripts.
      if (entries.length) {
        const { CoverageReport } = await import('monocart-coverage-reports');
        await new CoverageReport(coverageOptions).add(entries);
      }
    }
  },
  ownerState: [
    async ({ browser }, use, workerInfo) => {
      const path = `playwright/.auth/owner-${SLOT}.json`;
      await seedPortfolios(await ensureUser(OWNER_EMAIL), PORTFOLIOS);
      const page = await browser.newPage({ baseURL: workerInfo.project.use.baseURL });
      await signInWithMagicLink(page, OWNER_EMAIL);
      await page.context().storageState({ path });
      await page.context().close();
      await use(path);
    },
    { scope: 'worker' },
  ],
});

const LOCK_DIR = 'playwright/.locks';

/**
 * Runs `fn` while no other worker runs it under the same name: for tests that rewrite rows
 * every user shares (job_runs, job_triggers, market data they delete). The wait is added to
 * the test's timeout. A lock left by a worker that died is taken over.
 */
export async function exclusive<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const dir = `${LOCK_DIR}/${name}`;
  const info = base.info();
  const timeout = info.timeout;
  const started = Date.now();
  // Room to wait; set back to the test's own timeout plus the wait once the lock is taken.
  info.setTimeout(timeout + 120_000);
  await mkdir(LOCK_DIR, { recursive: true });
  for (;;) {
    try {
      await mkdir(dir);
      break;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      if (!(await holderAlive(dir))) await rm(dir, { recursive: true, force: true });
      else await new Promise((r) => setTimeout(r, 200));
    }
  }
  await writeFile(`${dir}/pid`, String(process.pid));
  info.setTimeout(timeout + (Date.now() - started));
  try {
    return await fn();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function holderAlive(dir: string): Promise<boolean> {
  const pid = Number(await readFile(`${dir}/pid`, 'utf8').catch(() => ''));
  // No pid yet: the holder has just created the lock and is about to write it.
  if (!pid) return true;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function admin(): Promise<APIRequestContext> {
  const { apiUrl, serviceKey } = localSupabase();
  return request.newContext({
    baseURL: apiUrl,
    extraHTTPHeaders: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}` },
  });
}

// Portfolio resets leave the auth user in place for the lifetime of this worker.
const userIds = new Map<string, string>();

export async function ensureUser(email: string): Promise<string> {
  const cached = userIds.get(email);
  if (cached) return cached;
  const id = await createOrFindUser(email);
  userIds.set(email, id);
  return id;
}

async function createOrFindUser(email: string): Promise<string> {
  const api = await admin();
  const created = await api.post('/auth/v1/admin/users', {
    data: { email, email_confirm: true },
  });
  if (created.ok()) return (await created.json()).id;
  const list = await api.get('/auth/v1/admin/users', { params: { per_page: 1000 } });
  const user = (await list.json()).users.find((u: { email: string }) => u.email === email);
  if (!user) throw new Error(`Could not create or find ${email}: ${await created.text()}`);
  return user.id;
}

/**
 * Resets a user's data to a known state: the given portfolios (deleting a portfolio
 * cascades to its holdings and cards) and no settings. Returns portfolio ids by name.
 */
export async function seedPortfolios(
  ownerId: string,
  names: string[],
  inactive: string[] = [],
): Promise<Record<string, string>> {
  const api = await admin();
  const params = { owner_id: `eq.${ownerId}` };
  await Promise.all([
    api.delete('/rest/v1/settings', { params }),
    api.delete('/rest/v1/mf_xirr', { params }),
    api.delete('/rest/v1/nps_xirr', { params }),
  ]);
  await api.delete('/rest/v1/portfolios', { params });
  await api.delete('/rest/v1/equity_securities', { params });
  await api.delete('/rest/v1/foreign_companies', { params });
  await api.delete('/rest/v1/expense_categories', { params }); // entries went with the portfolios
  await api.delete('/rest/v1/stock_symbol_map', { params });
  if (!names.length) return {};
  const rows = await adminInsert(
    'portfolios',
    names.map((name, i) => ({
      owner_id: ownerId,
      name,
      sort_order: i + 1,
      is_active: !inactive.includes(name),
    })),
  );
  return Object.fromEntries(rows.map((r) => [r['name'], r['id']]));
}

/** Inserts rows with the service role (bypasses RLS) and returns them. */
export async function adminInsert(
  table: string,
  rows: Record<string, unknown>[],
): Promise<Record<string, string>[]> {
  return adminWrite(table, rows, 'return=representation');
}

/** Inserts or replaces rows by primary key (shared market data tables). */
export async function adminUpsert(table: string, rows: Record<string, unknown>[]): Promise<void> {
  await adminWrite(table, rows, 'resolution=merge-duplicates,return=representation');
}

async function adminWrite(
  table: string,
  rows: Record<string, unknown>[],
  prefer: string,
): Promise<Record<string, string>[]> {
  const api = await admin();
  // Rows may omit optional fields; `columns` lets the omitted ones take their defaults.
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))].join(',');
  const res = await api.post(`/rest/v1/${table}`, {
    params: { columns },
    data: rows,
    headers: { Prefer: prefer },
  });
  expect(res.ok(), `${table}: ${await res.text()}`).toBe(true);
  return res.json();
}

/** Reads rows matching PostgREST filters with the service role. */
export async function adminSelect(
  table: string,
  filters: Record<string, string>,
): Promise<Record<string, string>[]> {
  const api = await admin();
  const res = await api.get(`/rest/v1/${table}`, { params: { select: '*', ...filters } });
  expect(res.ok(), `${table}: ${await res.text()}`).toBe(true);
  return res.json();
}

/** Deletes rows matching PostgREST filters with the service role. */
export async function adminDelete(table: string, filters: Record<string, string>): Promise<void> {
  const api = await admin();
  await api.delete(`/rest/v1/${table}`, { params: filters });
}

// Each worker owns a different holdings account. Keep only the session from its first
// real login, so later feature tests still start with clean browser preferences.
let holdingsSession: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;

/**
 * Gives the portfolios a Zerodha account and a CAMS investor, as Settings › Connections would. The
 * Vault ids are made up: only the database functions, which E2E does not reach here, read them.
 */
export async function connectPortfolios(ownerId: string, portfolioIds: string[]): Promise<void> {
  const owned = portfolioIds.map((id) => ({ owner_id: ownerId, portfolio_id: id }));
  await adminInsert(
    'kite_accounts',
    owned.map((row) => ({ ...row, api_key: 'samplekey', api_secret_id: randomUUID() })),
  );
  await adminInsert(
    'cams_investors',
    owned.map((row) => ({
      ...row,
      email: 'sample@example.com',
      confirmation_text: 'Sent to {email}, reference {reference}',
      pdf_password_secret_id: randomUUID(),
      gmail_app_password_secret_id: randomUUID(),
    })),
  );
}

export async function useHoldingsSession(page: Page): Promise<void> {
  if (holdingsSession) {
    await page.context().setStorageState(holdingsSession);
    return;
  }
  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  const state = await page.context().storageState();
  for (const origin of state.origins) {
    origin.localStorage = origin.localStorage.filter((item) => item.name.endsWith('-auth-token'));
  }
  holdingsSession = state;
}

/** Signs in through the real flow: request a magic link, read it from Mailpit, open it. */
export async function signInWithMagicLink(page: Page, email: string): Promise<void> {
  const html = await requestSignInEmail(page, email);
  const link = (/href="([^"]*\/auth\/v1\/verify[^"]*)"/.exec(html)?.[1] ?? '').replaceAll(
    '&amp;',
    '&',
  );
  expect(link, 'sign-in link in the email').not.toBe('');
  await page.goto(link);
  await expect(page).toHaveURL(/\/overview$/);
}

/** Asks for a sign-in email on /login and returns its HTML (link and code). */
export async function requestSignInEmail(page: Page, email: string): Promise<string> {
  const mail = await request.newContext({ baseURL: localSupabase().mailpitUrl });
  // Only this address's mail: other workers are signing in at the same time.
  await mail.delete('/api/v1/search', { params: { query: `to:${email}` } });

  // Supabase sends one email per address per second, so back-to-back sign-ins can be
  // refused; retry on a freshly loaded page so the result is always the new attempt's.
  const sent = page.getByText('Check your email.');
  const refused = page.getByText('Could not send the link');
  await expect(async () => {
    await page.goto('/login');
    await page.getByLabel('Email').fill(email);
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(sent.or(refused)).toBeVisible();
    expect(await sent.isVisible(), `Supabase would not send a magic link to ${email}`).toBe(true);
  }).toPass({ intervals: [1500], timeout: 15_000 });

  let html = '';
  await expect
    .poll(
      async () => {
        const found = await mail.get('/api/v1/search', { params: { query: `to:${email}` } });
        const [message] = (await found.json()).messages ?? [];
        if (!message) return '';
        html = (await (await mail.get(`/api/v1/message/${message.ID}`)).json()).HTML;
        return html;
      },
      { message: 'sign-in email', timeout: 15_000 },
    )
    .not.toBe('');
  return html;
}

/** Selects an option from an Optimus UI dropdown, including overlays appended to the body. */
export async function chooseOption(control: Locator, name: string | RegExp): Promise<void> {
  await control.click();
  const options = control.page().getByRole('listbox');
  await options.getByRole('option', { name, exact: typeof name === 'string' }).click();
  await expect(options).toBeHidden();
}

/** Cancels a dialog that has unsaved changes and confirms discarding them. */
export async function cancelAndDiscard(dialog: Locator): Promise<void> {
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toBeHidden();
}

/** A stat card by its exact label. */
export function statCard(page: Page, label: string) {
  return page
    .locator('app-stat-card')
    .filter({ has: page.getByRole('heading', { name: label, exact: true }) });
}

/**
 * Waits until no CSS animation or transition is running (Optimus UI dialogs, overlays, selected
 * states). Endless ones, such as loading skeletons, are ignored.
 */
export async function animationsDone(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity,
      ),
  );
}

/**
 * Closes every toast. One under the pointer never times out, so on phones it can cover a button
 * for good: closing the top toast slides the next one under the pointer.
 */
export async function closeToasts(page: Page): Promise<void> {
  const close = page.locator('.p-toast-message').getByRole('button', { name: 'Close' });
  await expect(async () => {
    if (await close.count()) await close.first().click({ timeout: 1000 });
    await expect(close).toHaveCount(0, { timeout: 500 });
  }).toPass();
}

/**
 * Opens Settings and waits until every section has loaded. Until then the buttons lower down
 * move, and a tap can land where one was a moment ago (seen on iPhone in CI).
 */
export async function openSettings(page: Page): Promise<void> {
  await page.goto('/settings');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('button', { name: 'Run data check again' })).toBeEnabled();
}

/** Switches the device theme and waits until the app has applied it and finished fading. */
export async function setColorScheme(page: Page, colorScheme: 'light' | 'dark'): Promise<void> {
  await page.emulateMedia({ colorScheme });
  await page.waitForFunction(
    (dark) => document.documentElement.classList.contains('app-dark') === dark,
    colorScheme === 'dark',
  );
  await animationsDone(page);
}

/** Saves a full-page screenshot under test-results/screens for visual review. */
export async function screenshot(page: Page, name: string, project: string): Promise<void> {
  await animationsDone(page);
  await page.screenshot({ path: `test-results/screens/${name}-${project}.png`, fullPage: true });
}

/** Captures the redesign preview in both themes using the spec's synthetic data. */
export async function previewScreenshots(page: Page, name: string, project: string): Promise<void> {
  const viewport = page.viewportSize();
  const toggleTheme = (theme: 'light' | 'dark') =>
    page.getByRole('button', { name: `Switch to ${theme} theme` });
  const startedDark = await toggleTheme('light').isVisible();
  if (startedDark) await toggleTheme('light').click();
  for (const theme of ['light', 'dark'] as const) {
    if (theme === 'dark') await toggleTheme(theme).click();
    await animationsDone(page);
    if (viewport && viewport.width < 768) {
      await page.setViewportSize({ ...viewport, width: 360 });
      await expectNoHorizontalScroll(page);
      await page.setViewportSize(viewport);
    }
    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      window.scrollTo(0, 0);
    });
    await page.screenshot({ path: `test-results/screens/${name}-${theme}-${project}.png` });
  }
  if (!startedDark) await toggleTheme('light').click();
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Picks `iso` (YYYY-MM-DD) in a date field (`app-date-input`, Optimus UI DatePicker) the way a
 * phone user must: open the calendar, then year, month and day. Works on every project.
 */
export async function pickDate(page: Page, input: Locator, iso: string): Promise<void> {
  const [year, month, day] = iso.split('-').map(Number);
  await input.click();
  const panel = page.locator('.p-datepicker-panel');
  await expect(panel).toBeVisible();
  await panel.locator('.p-datepicker-select-year').click();
  // The year view shows a decade at a time: step to the one holding `year`
  const years = panel.locator('.p-datepicker-year-view .p-datepicker-year');
  await expect(years.first()).toBeVisible();
  // The selected cell repeats its text in a hidden span ("2026 2026"), so allow repeats.
  const exact = (text: string | number) => new RegExp(String.raw`^\s*${text}(?:\s+${text})?\s*$`);
  for (let i = 0; i < 10 && !(await years.filter({ hasText: exact(year) }).count()); i++) {
    const first = Number((await years.first().textContent())?.trim());
    const before = await years.first().textContent();
    await panel.getByRole('button', { name: year < first ? /previous/i : /next/i }).click();
    await expect(years.first()).not.toHaveText(before ?? '');
  }
  await years.filter({ hasText: exact(year) }).click();
  const months = panel.locator('.p-datepicker-month-view .p-datepicker-month');
  await months.filter({ hasText: exact(MONTHS[month - 1]) }).click();
  await panel
    .locator('td:not(.p-datepicker-other-month) .p-datepicker-day')
    .filter({ hasText: exact(day) })
    .click();
  await expect(panel).toBeHidden();
}

/** Fails if the page scrolls horizontally. */
export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow, 'horizontal page overflow (px)').toBeLessThanOrEqual(0);
}

/** Phone-sized projects: Chrome at 390x844 and WebKit as an iPhone. */
export function isMobile(testInfo: TestInfo): boolean {
  return testInfo.project.name === 'mobile' || testInfo.project.name === 'iphone';
}

/**
 * A size from docs/UI_SPEC.md as it renders in this project: desktop scales everything in rem
 * to 80% (Density); phones show it as written. Borders stay 1px, so add them separately.
 */
export function designPx(testInfo: TestInfo, px: number): number {
  return isMobile(testInfo) ? px : Number((px * 0.8).toFixed(2));
}

export async function choosePortfolio(page: Page, name: string): Promise<void> {
  const trigger = page.getByRole('button', { name: /^Change portfolio:/ });
  await trigger.click();
  const sheet = page.getByRole('dialog', { name: 'Choose portfolio' });
  await sheet.getByRole('button', { name, exact: true }).click();
  await expect(sheet).toBeHidden();
  await expect(trigger).toHaveText(name === 'All' ? 'All portfolios' : name);
}
