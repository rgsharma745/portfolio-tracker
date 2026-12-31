import type { Page } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  chooseOption,
  choosePortfolio,
  connectPortfolios,
  ensureUser,
  expectNoHorizontalScroll,
  isMobile,
  screenshot,
  seedPortfolios,
  statCard,
  useHoldingsSession,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });
// Each scenario seeds its worker's portfolios and uses its own E2EKITE symbols.
test.describe.configure({ mode: 'parallel' });

const HOLDINGS = [
  {
    tradingsymbol: 'E2EKITE',
    exchange: 'NSE',
    isin: 'INE000E2E001',
    quantity: 3,
    t1_quantity: 1,
    average_price: 125.5,
  },
  {
    tradingsymbol: 'E2EKITEB',
    exchange: 'BSE',
    isin: 'INE000E2E002',
    quantity: 2,
    t1_quantity: 0,
    average_price: 40,
  },
  {
    tradingsymbol: 'E2EKITESOLD',
    exchange: 'NSE',
    isin: 'INE000E2E003',
    quantity: 0,
    t1_quantity: 0,
    average_price: 10,
  },
];

interface KiteStub {
  calls: string[];
  /** The state the stubbed login sends back to the callback (defaults to the one issued). */
  returnState?: string;
}

/**
 * Stubs the Worker's /api/kite/* routes: the real ones would send the owner to Zerodha and call
 * the Kite API. The login URL points straight back at the app's callback, as Zerodha would.
 */
async function stubKite(page: Page, stub: KiteStub): Promise<void> {
  await page.route('**/api/kite/*', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    // allHeaders(): WebKit leaves Authorization out of headers().
    const auth = (await request.allHeaders())['authorization'] ?? '';
    const body = JSON.stringify(request.postDataJSON());
    stub.calls.push(`${request.method()} ${path} ${/^Bearer \S+$/.test(auth)} ${body}`);
    if (path.endsWith('/login')) {
      const state = 'stE2E';
      const back = new URLSearchParams({
        request_token: 'reqE2E',
        status: 'success',
        state: stub.returnState ?? state,
      });
      await route.fulfill({ json: { url: `/stocks/kite-callback?${back.toString()}`, state } });
    } else {
      await route.fulfill({ json: { holdings: HOLDINGS } });
    }
  });
}

test('stocks: sync Indian holdings from Kite through the import preview', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Family', 'Parents']);
  await connectPortfolios(ownerId, [ids['Me'], ids['Family']]);
  const holding = (symbol: string, quantity: number, invested: number) => ({
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    market: 'IN',
    currency: 'INR',
    symbol,
    quantity,
    invested,
  });
  await adminInsert('stock_holdings', [holding('E2EKITE', 1, 100), holding('E2EKITEOLD', 5, 50)]);
  const stub: KiteStub = { calls: [] };
  await stubKite(page, stub);
  await useHoldingsSession(page);
  await page.goto('/stocks/india');
  await choosePortfolio(page, 'All');

  const actions = page.getByRole('button', { name: 'Holdings actions' });
  await actions.click();
  await expect(
    page.getByRole('dialog', { name: 'Holdings actions' }).getByRole('button'),
  ).toHaveText([
    'Add stock',
    'Import CSV',
    'Sync from Kite',
    'Export CSV',
    ...(isMobile(testInfo) ? ['Show compact rows'] : []),
  ]);
  await page.getByRole('button', { name: 'Sync from Kite' }).click();

  const sync = page.getByRole('dialog', { name: 'Sync from Kite' });
  const portfolio = sync.getByRole('combobox', { name: 'Portfolio' });
  const proceed = sync.getByRole('button', { name: 'Continue to Zerodha' });
  await expect(portfolio).toContainText('Choose a portfolio');
  await proceed.click();
  await expect(sync.getByRole('alert')).toContainText('Choose a portfolio.');
  // Only connected portfolios are offered.
  await portfolio.click();
  await expect(page.getByRole('option')).toHaveText(['Me', 'Family']);
  await page.getByRole('option', { name: 'Me' }).click();
  await expect(portfolio).toHaveText('Me');
  await expect(sync).toContainText('Not synced yet.');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-kite-sync', testInfo.project.name);
  await proceed.click();

  const dialog = page.getByRole('dialog', { name: 'Import Indian stocks' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/stocks\/india$/);
  await expect(dialog.getByText('Kite', { exact: true })).toBeVisible();
  // The holdings are Me's, so the preview cannot send them to another portfolio.
  const into = dialog.getByRole('combobox', { name: 'Portfolio' });
  await expect(into).toHaveText('Me');
  await expect(into).toBeDisabled();
  await expect(dialog.getByRole('status')).toHaveText('2 holdings ready to import.');
  await expect(dialog.getByRole('heading', { name: 'Holdings in Zerodha (2)' })).toBeVisible();
  await expect(dialog).not.toContainText('listed on BSE');
  const preview = dialog.getByRole(isMobile(testInfo) ? 'list' : 'table', {
    name: 'Holdings preview',
  });
  // 3 + 1 T1 share at ₹125.50; the sold-out holding is left out.
  await expect(preview).toContainText('E2EKITE');
  await expect(preview).toContainText('₹502.00');
  await expect(preview).not.toContainText('E2EKITESOLD');
  await expect(preview).toContainText('Already held');
  await expect(preview).toContainText('New');
  const missing = dialog.getByRole('region', { name: 'Missing from Zerodha (1)' });
  await missing
    .getByRole('group', { name: 'E2EKITEOLD' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-kite-preview', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Import and delete (1)' }).click();
  await expect(dialog).toBeHidden();

  // The result is a toast (bottom right on desktop, above the bottom bar on phones).
  await expect(
    page.getByRole('alert').filter({
      hasText: 'Imported 2 holdings from Kite into Me. Deleted 1 holding.',
    }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('E2EKITEB', { exact: true })).toBeVisible();
  await expect(page.getByText('E2EKITEOLD', { exact: true })).toBeHidden();
  expect(stub.calls).toEqual([
    `POST /api/kite/login true {"portfolio":"${ids['Me']}"}`,
    `POST /api/kite/holdings true {"portfolio":"${ids['Me']}","request_token":"reqE2E"}`,
  ]);

  // The sync time is stored in settings (so it survives a reload and shows on other devices).
  // It shows only for one selected portfolio, as just the time.
  // It is a chip under Invested, in friendly words ("Today, 11:04 AM"; around midnight it can
  // already be "Yesterday"), with a screen-reader label and the full time as its tooltip.
  const invested = statCard(page, 'Invested');
  const syncedAt = invested.locator('time');
  const recent = /^(Today|Yesterday), \d{1,2}:\d{2} [AP]M$/;
  await expect(syncedAt).toHaveCount(0);
  await choosePortfolio(page, 'Me');
  await expect(syncedAt).toHaveText(recent);
  await expect(syncedAt).toHaveAttribute(
    'title',
    /^\w+day, \d{1,2} \w{3} \d{4}, \d{1,2}:\d{2} [AP]M$/,
  );
  await expect(invested.getByText('Synced from Kite')).toBeAttached();
  await page.reload();
  await expect(syncedAt).toHaveText(recent);
  // Family was never synced (and has no stocks, so no summary at all).
  await choosePortfolio(page, 'Family');
  await expect(page.locator('app-stat-card time')).toHaveCount(0);
  // The selected portfolio syncs with its own account (Family has no stocks yet, so its empty
  // state offers Sync from Kite).
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  await expect(portfolio).toHaveText('Family');
  await expect(sync).toContainText('Not synced yet.');
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();
  // Parents has no Zerodha account.
  await choosePortfolio(page, 'Parents');
  await expect(page.getByRole('button', { name: 'Import CSV' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync from Kite' })).toHaveCount(0);
  await choosePortfolio(page, 'All');
  await expectNoHorizontalScroll(page);

  await actions.click();
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  await chooseOption(portfolio, 'Me');
  await expect(sync).toContainText(/Last synced \d{1,2} \w{3} \d{4}, .+ [AP]M\./);
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();
});

test('stocks: a Kite login that was cancelled or not started here changes nothing', async ({
  page,
}) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await connectPortfolios(ownerId, [ids['Me']]);
  const stub: KiteStub = { calls: [], returnState: 'forged' };
  await stubKite(page, stub);
  await useHoldingsSession(page);

  const failure = page.getByRole('alert');
  await page.goto('/stocks/kite-callback?status=cancelled&state=x');
  await expect(failure).toContainText('Could not sync from Zerodha');
  await expect(failure).toContainText('cancelled');
  await expect(page).toHaveURL(/\/stocks\/kite-callback$/);

  // The login comes back with a state this browser never issued.
  await page.goto('/stocks/india');
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  const sync = page.getByRole('dialog', { name: 'Sync from Kite' });
  await expect(sync.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Me');
  await sync.getByRole('button', { name: 'Continue to Zerodha' }).click();
  await expect(failure).toContainText('not started in this browser');
  await expect(page).not.toHaveURL(/request_token/);
  expect(stub.calls.some((call) => call.includes('/holdings'))).toBe(false);

  await failure.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/stocks\/india$/);
  await expect(page.getByRole('dialog', { name: 'Sync from Kite' })).toBeVisible();
});

test('stocks: a Kite login from the installed app can finish in another window', async ({
  page,
}) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await connectPortfolios(ownerId, [ids['Me']]);
  await stubKite(page, { calls: [] });
  await useHoldingsSession(page);

  // Zerodha's page opens outside this window, so the callback never loads here.
  let callback = '';
  await page.route('**/stocks/kite-callback?*', async (route) => {
    callback = route.request().url();
    await route.abort();
  });
  await page.goto('/stocks/india');
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  const sync = page.getByRole('dialog', { name: 'Sync from Kite' });
  await expect(sync.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Me');
  await sync.getByRole('button', { name: 'Continue to Zerodha' }).click();
  await expect.poll(() => callback).toContain('request_token=');

  const other = await page.context().newPage();
  await stubKite(other, { calls: [] });
  await other.goto(callback);
  await expect(other).toHaveURL(/\/stocks\/india$/);
  await expect(other.getByRole('dialog').getByText('E2EKITEB', { exact: true })).toBeVisible();
  await other.close();
});
