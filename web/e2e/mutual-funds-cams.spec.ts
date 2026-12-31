import type { Page } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminDelete,
  adminInsert,
  adminSelect,
  chooseOption,
  choosePortfolio,
  connectPortfolios,
  ensureUser,
  expectNoHorizontalScroll,
  isMobile,
  pickDate,
  previewScreenshots,
  screenshot,
  seedPortfolios,
  statCard,
  useHoldingsSession,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });
// Each scenario seeds its worker's portfolios and uses its own e2e-cams scheme codes.
test.describe.configure({ mode: 'parallel' });

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();

interface CamsStub {
  calls: string[];
  /** What the queue function and the job would leave behind. */
  onPost?: (body: Record<string, string>) => Promise<void>;
}

/** Stubs the Worker's /api/cams/* routes: the real ones start a GitHub workflow. */
async function stubCams(page: Page, stub: CamsStub): Promise<void> {
  await page.route('**/api/cams/*', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // allHeaders(): WebKit leaves Authorization out of headers().
    const auth = (await request.allHeaders())['authorization'] ?? '';
    const body = request.postDataJSON() as Record<string, string>;
    stub.calls.push(`${path} ${/^Bearer \S+$/.test(auth)} ${JSON.stringify(body)}`);
    await stub.onPost?.(body);
    await route.fulfill({
      status: 202,
      json: { status: 'started', nextAllowedAt: minutesAgo(-30) },
    });
  });
}

/** Replaces the owner's sync rows, as the queue function and the job would. */
async function setSync(ownerId: string, values: Record<string, unknown>): Promise<void> {
  await adminDelete('cams_syncs', { owner_id: `eq.${ownerId}` });
  await adminInsert('cams_syncs', [{ owner_id: ownerId, to_date: '2026-12-01', ...values }]);
}

const fund = (n: number, values: Record<string, unknown> = {}) => ({
  scheme_code: `e2e-cams-${n}`,
  scheme_name: `E2E Sample Flexi Cap Fund ${n} Direct Plan Growth`,
  folio: `E2ECAMS${n}/0`,
  units: '100.5',
  invested: '12000',
  current_units: null,
  current_invested: null,
  ...values,
});

test('mutual funds: request a CAMS statement, review it and import it', async ({
  page,
}, testInfo) => {
  test.setTimeout(90_000);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Family', 'Parents']);
  await connectPortfolios(ownerId, [ids['Me'], ids['Family']]);
  const [saved] = await adminInsert('mf_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_code: 'e2e-cams-1',
      scheme_name: 'E2E Sample Flexi Cap Fund 1 Direct Plan Growth',
      folio: 'E2ECAMS1/0',
      units: 90,
      invested: 10000,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_code: 'e2e-cams-kept',
      scheme_name: 'E2E Kept Fund',
      units: 5,
      invested: 500,
    },
  ]);
  const stub: CamsStub = {
    calls: [],
    onPost: (body) =>
      setSync(ownerId, {
        portfolio_id: body['portfolio'],
        from_date: body['from_date'],
        runner: body['runner'],
        status: 'waiting',
        requested_at: minutesAgo(0),
      }),
  };
  await stubCams(page, stub);
  await useHoldingsSession(page);
  await page.goto('/mutual-funds');
  await choosePortfolio(page, 'All');

  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Holdings actions' }).getByRole('button'),
  ).toHaveText([
    'Add fund',
    'Sync from CAMS',
    'Export CSV',
    ...(isMobile(testInfo) ? ['Show compact rows'] : []),
  ]);
  await page.getByRole('button', { name: 'Sync from CAMS' }).click();

  const sync = page.getByRole('dialog', { name: 'Sync from CAMS' });
  // By default the owner fills in the CAMS form; the scenario after this one covers that.
  await chooseOption(sync.getByRole('combobox', { name: 'How to request' }), 'Request it for me');
  await expect(sync.getByLabel('Statement to')).toHaveCount(0);
  const request = sync.getByRole('button', { name: 'Request statement' });
  await request.click();
  await expect(sync.getByRole('alert')).toContainText('Choose a portfolio.');
  await chooseOption(sync.getByRole('combobox', { name: 'Portfolio' }), 'Me');
  await expect(sync).toContainText('This portfolio has no imported transactions yet.');
  await pickDate(page, sync.getByLabel('Statement from'), '2020-04-01');
  // Each request chooses where it runs; GitHub Actions unless the last one ran elsewhere.
  const runner = sync.getByRole('combobox', { name: 'Run on' });
  await expect(runner).toHaveText('GitHub Actions');
  await chooseOption(runner, 'My server');
  await expect(sync).toContainText('Starts when your server next checks for syncs.');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-sync', testInfo.project.name);
  await request.click();
  await expect(sync).toBeHidden();
  expect(stub.calls).toEqual([
    `/api/cams/sync true {"portfolio":"${ids['Me']}","from_date":"2020-04-01","runner":"server"}`,
  ]);

  const status = page.locator('.cams-status');
  // Only the portfolio the statement is for shows its card; the message says where to look.
  await expect(page.getByRole('alert').filter({ hasText: 'Select Me to see' })).toBeVisible();
  await expect(status).toHaveCount(0);
  await choosePortfolio(page, 'Family');
  await expect(page.getByRole('heading', { name: 'No mutual funds yet' })).toBeVisible();
  await expect(status).toHaveCount(0);
  await choosePortfolio(page, 'Me');
  await expect(page.getByRole('status').filter({ has: status })).toContainText(
    'Waiting for the CAMS email',
  );
  await expect(status.getByRole('button')).toHaveCount(0);

  // The job stores the parsed statement; nothing in holdings has changed yet.
  await setSync(ownerId, {
    portfolio_id: ids['Me'],
    from_date: '2020-04-01',
    status: 'ready',
    preview: {
      transactions: [
        {
          source_key: 'c'.repeat(64),
          scheme_code: 'e2e-cams-1',
          scheme_name: 'E2E Sample Flexi Cap Fund 1 Direct Plan Growth',
          folio: 'E2ECAMS1/0',
          transaction_date: '2024-05-06',
          transaction_type: 'PURCHASE',
          description: 'Purchase',
          amount: '2000',
          units: '10.5',
          nav: '190.4762',
          balance: '100.5',
        },
      ],
      holdings: [
        fund(1, { id: saved['id'], current_units: '90', current_invested: '10000' }),
        ...Array.from({ length: 20 }, (_, i) => fund(i + 2)),
        fund(40, { units: '0', invested: '0' }),
      ],
    },
  });
  await page.reload();
  await expect(status).toContainText('Statement ready');
  await expect(page.getByText('E2E Sample Flexi Cap Fund 2 Direct')).toHaveCount(0);
  await previewScreenshots(page, 'mf-cams-ready', testInfo.project.name);
  await status.getByRole('button', { name: 'Review import' }).click();

  const review = page.getByRole('dialog', { name: 'Import mutual funds' });
  await expect(review.getByRole('heading', { name: 'Funds in the statement (22)' })).toBeVisible();
  const preview = review.getByRole(isMobile(testInfo) ? 'list' : 'table', {
    name: 'Statement preview',
  });
  await expect(preview).toContainText('Update · Folio E2ECAMS1/0');
  await expect(preview).toContainText('was 90');
  await expect(preview).toContainText('was ₹10,000.00');
  await expect(preview).toContainText('New · Closed · Folio E2ECAMS40/0');
  await expect(review).toContainText('1 open fund is not in this statement');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-review', testInfo.project.name);
  if (isMobile(testInfo)) {
    // Labels share one left edge and values one right edge, in the summary and in every card.
    const edges = await review.locator('.cams-facts, .import-metrics').evaluateAll((lists) => {
      const all = (tag: string, side: 'left' | 'right') =>
        lists.flatMap((list) =>
          [...list.querySelectorAll(tag)].map((el) => {
            const text = document.createRange();
            text.selectNodeContents(el);
            return Math.round(text.getBoundingClientRect()[side]);
          }),
        );
      return { labels: [...new Set(all('dt', 'left'))], values: [...new Set(all('dd', 'right'))] };
    });
    expect(edges.labels).toHaveLength(1);
    expect(edges.values).toHaveLength(1);
    await preview.getByText('was 90').scrollIntoViewIfNeeded();
    await screenshot(page, 'mf-cams-review-changed', testInfo.project.name);
  }
  await review.getByRole('button', { name: 'Import holdings' }).click();
  await expect(review).toBeHidden();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Imported 22 funds from CAMS into Me.' }),
  ).toBeInViewport({ ratio: 1 });
  await expect(status).toHaveCount(0);
  await expect(page.getByText('E2E Sample Flexi Cap Fund 2 Direct').first()).toBeVisible();
  await expect(page.getByText('E2E Kept Fund').first()).toBeVisible();
  const [updated] = await adminSelect('mf_holdings', { id: `eq.${String(saved['id'])}` });
  expect(updated).toMatchObject({ units: 100.5, invested: 12000 });

  // Like the Kite chip: only for the selected portfolio.
  await choosePortfolio(page, 'All');
  const syncedAt = statCard(page, 'Invested').locator('time');
  await expect(syncedAt).toHaveCount(0);
  await choosePortfolio(page, 'Me');
  await expect(syncedAt).toHaveText(/^(Today|Yesterday), \d{1,2}:\d{2} [AP]M$/);
  const [stored] = await adminSelect('settings', {
    owner_id: `eq.${ownerId}`,
    key: 'eq.mf_sync',
  });
  expect(stored['value']).toMatchObject({
    [ids['Me']]: { portfolioId: ids['Me'], holdings: 22 },
  });
  await expect(statCard(page, 'Invested').getByText('Synced from CAMS')).toBeAttached();
  await previewScreenshots(page, 'mf-cams-imported', testInfo.project.name);
  // The empty page offers the sync as well.
  await choosePortfolio(page, 'Family');
  await page.getByRole('button', { name: 'Sync from CAMS' }).click();
  await expect(sync.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Family');
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();
  // Parents has no CAMS connection.
  await choosePortfolio(page, 'Parents');
  await expect(page.getByRole('heading', { name: 'No mutual funds yet' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync from CAMS' })).toHaveCount(0);
});

test('mutual funds: wait for a CAMS statement requested by hand', async ({ page }, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await connectPortfolios(ownerId, [ids['Me']]);
  const row = { portfolio_id: ids['Me'], from_date: '2020-04-01' };
  // CAMS refused the job a minute ago; that does not hold back a request made by hand.
  await setSync(ownerId, { ...row, status: 'failed', started_at: minutesAgo(1) });
  const stub: CamsStub = {
    calls: [],
    onPost: (body) =>
      setSync(ownerId, {
        ...row,
        to_date: body['to_date'],
        runner: body['runner'],
        method: 'manual',
        status: 'waiting',
        requested_at: minutesAgo(0),
      }),
  };
  await stubCams(page, stub);
  await useHoldingsSession(page);
  await page.goto('/mutual-funds');
  const status = page.locator('.cams-status');
  await status.getByRole('button', { name: 'Sync again' }).click();

  const sync = page.getByRole('dialog', { name: 'Sync from CAMS' });
  await expect(sync.getByRole('combobox', { name: 'How to request' })).toHaveText(
    "I'll request it myself",
  );
  // Never followed: tests do not contact CAMS.
  const link = sync.getByRole('link', { name: 'Open the CAMS form' });
  await expect(link).toHaveAttribute('href', /^https:\/\/www\.camsonline\.com\//);
  await expect(link).toHaveAttribute('target', '_blank');
  await pickDate(page, sync.getByLabel('Statement to'), '2026-11-30');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-manual', testInfo.project.name);
  // The theme button is behind the dialog, but the app follows the system setting.
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/app-dark/);
  await screenshot(page, 'mf-cams-manual-dark', testInfo.project.name);
  await page.emulateMedia({ colorScheme: 'light' });
  await sync.getByRole('button', { name: 'Look for the email' }).click();
  await expect(sync).toBeHidden();
  expect(stub.calls).toEqual([
    `/api/cams/await true {"portfolio":"${ids['Me']}","from_date":"2020-04-01","to_date":"2026-11-30","runner":"github"}`,
  ]);
  await expect(status).toContainText('Waiting for the CAMS email');

  // The job says why it skipped an email, so the owner can correct the dates.
  const skipped = 'A CAMS email was skipped: it covers another period. Still waiting.';
  await setSync(ownerId, { ...row, method: 'manual', status: 'waiting', message: skipped });
  await page.reload();
  await expect(status).toContainText(skipped);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-skipped', testInfo.project.name);
});

test('mutual funds: a late or failed CAMS sync says what to do next', async ({
  page,
}, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await connectPortfolios(ownerId, [ids['Me']]);
  const row = { portfolio_id: ids['Me'], from_date: '2025-01-01' };
  await setSync(ownerId, {
    ...row,
    status: 'waiting',
    started_at: minutesAgo(35),
    requested_at: minutesAgo(35),
    message: 'CAMS has not emailed the statement yet.',
  });
  const stub: CamsStub = { calls: [] };
  await stubCams(page, stub);
  await useHoldingsSession(page);
  await page.goto('/mutual-funds');

  const status = page.locator('.cams-status');
  await expect(status).toContainText('CAMS has not emailed the statement yet.');
  stub.onPost = () => setSync(ownerId, { ...row, status: 'waiting', requested_at: minutesAgo(35) });
  await status.getByRole('button', { name: 'Check again' }).click();
  await expect(status.getByRole('button')).toHaveCount(0);
  expect(stub.calls).toEqual([`/api/cams/check true {"portfolio":"${ids['Me']}"}`]);

  // Starting a sync while an email is awaited offers the check first, not a second request.
  await setSync(ownerId, {
    ...row,
    status: 'waiting',
    started_at: minutesAgo(20),
    requested_at: minutesAgo(20),
  });
  await page.reload();
  const sync = page.getByRole('dialog', { name: 'Sync from CAMS' });
  await page.getByRole('button', { name: 'Sync from CAMS' }).click();
  await expect(sync).toContainText('is already requested');
  await expect(sync.getByLabel('Statement from')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-awaited', testInfo.project.name);
  await sync.getByLabel('Request a new statement instead').check();
  await expect(sync.getByLabel('Statement from')).toBeVisible();
  await expect(sync.getByRole('button', { name: 'Look for the email' })).toBeVisible();
  await sync.getByLabel('Request a new statement instead').uncheck();
  await sync.getByRole('button', { name: 'Check for the email' }).click();
  await expect(sync).toBeHidden();
  expect(stub.calls).toEqual(Array(2).fill(`/api/cams/check true {"portfolio":"${ids['Me']}"}`));

  // A sync left to the owner's server says so, and what to do if the server does not take it.
  await setSync(ownerId, { ...row, runner: 'server', status: 'queued' });
  await page.reload();
  await expect(status).toContainText('Waiting for your server');
  await expect(status.getByRole('button')).toHaveCount(0);
  await setSync(ownerId, {
    ...row,
    runner: 'server',
    status: 'queued',
    started_at: minutesAgo(31),
  });
  await page.reload();
  await expect(status).toContainText('Your server has not started the sync');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-server-late', testInfo.project.name);
  await status.getByRole('button', { name: 'Sync again' }).click();
  await expect(sync.getByRole('combobox', { name: 'Run on' })).toHaveText('My server');
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();

  await setSync(ownerId, {
    ...row,
    status: 'failed',
    started_at: minutesAgo(35),
    message: 'No matching statement arrived within two days. Sync again.',
  });
  await page.reload();
  await expect(status).toContainText('No matching statement arrived within two days.');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'mf-cams-failed', testInfo.project.name);
  await status.getByRole('button', { name: 'Sync again' }).click();
  await expect(sync.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Me');
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();
  await status.getByRole('button', { name: /^Dismiss/ }).click();
  await expect(status).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No mutual funds yet' })).toBeVisible();
  await expect(status).toHaveCount(0);
});
