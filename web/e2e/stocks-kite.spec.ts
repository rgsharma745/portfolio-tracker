import type { Page } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  chooseOption,
  choosePortfolio,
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

const ACCOUNTS = [
  { id: 'a1', label: 'Sample One' },
  { id: 'a2', label: 'Sample Two' },
];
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
    const body = request.method() === 'POST' ? JSON.stringify(request.postDataJSON()) : '';
    stub.calls.push(`${request.method()} ${path} ${/^Bearer \S+$/.test(auth)} ${body}`.trim());
    if (path.endsWith('/accounts')) {
      await route.fulfill({ json: { accounts: ACCOUNTS } });
    } else if (path.endsWith('/login')) {
      const { account } = request.postDataJSON() as { account: string };
      const state = 'st' + account;
      const back = new URLSearchParams({
        request_token: 'reqE2E',
        status: 'success',
        account,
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
  const ids = await seedPortfolios(ownerId, ['Me', 'Family']);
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
  const account = sync.getByRole('combobox', { name: 'Zerodha account' });
  const portfolio = sync.getByRole('combobox', { name: 'Portfolio' });
  const proceed = sync.getByRole('button', { name: 'Continue to Zerodha' });
  await expect(account).toContainText('Choose an account');
  await proceed.click();
  await expect(sync.getByRole('alert')).toContainText('Choose a Zerodha account.');
  await chooseOption(account, 'Sample One');
  await expect(portfolio).toContainText('Choose a portfolio');
  await chooseOption(portfolio, 'Me');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-kite-sync', testInfo.project.name);
  await proceed.click();

  const dialog = page.getByRole('dialog', { name: 'Import Indian stocks' });
  await expect(dialog).toBeVisible();
  await expect(page).toHaveURL(/\/stocks\/india$/);
  await expect(dialog.getByText('Kite (Sample One)')).toBeVisible();
  await expect(dialog.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Me');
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
      hasText: 'Imported 2 holdings from Kite (Sample One) into Me. Deleted 1 holding.',
    }),
  ).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('E2EKITEB', { exact: true })).toBeVisible();
  await expect(page.getByText('E2EKITEOLD', { exact: true })).toBeHidden();
  // The accounts list also reloads after the redirect, in parallel with the holdings call.
  expect(stub.calls.filter((call) => !call.includes('/accounts'))).toEqual([
    'POST /api/kite/login true {"account":"a1"}',
    'POST /api/kite/holdings true {"account":"a1","request_token":"reqE2E"}',
  ]);
  expect(stub.calls.filter((call) => call.includes('/accounts'))).toEqual(
    Array(2).fill('GET /api/kite/accounts true'),
  );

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
  // The portfolio chosen on the page wins over the one remembered for the account (Family has
  // no stocks yet, so its empty state offers Sync from Kite).
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  await expect(portfolio).toHaveText('Family');
  await chooseOption(account, 'Sample One');
  await expect(portfolio).toHaveText('Family');
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();
  await choosePortfolio(page, 'All');
  await expectNoHorizontalScroll(page);

  // With All, the portfolio is remembered for that account, not for the other one.
  await actions.click();
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  await chooseOption(account, 'Sample One');
  await expect(portfolio).toHaveText('Me');
  await expect(sync).toContainText(/Last synced \d{1,2} \w{3} \d{4}, .+ into Me\./);
  await chooseOption(account, 'Sample Two');
  await expect(portfolio).toContainText('Choose a portfolio');
  await expect(sync).toContainText('Not synced from this account yet.');
  await sync.getByRole('button', { name: 'Cancel' }).click();
  await expect(sync).toBeHidden();
});

test('stocks: a Kite login that was cancelled or not started here changes nothing', async ({
  page,
}) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedPortfolios(ownerId, ['Me']);
  const stub: KiteStub = { calls: [], returnState: 'forged' };
  await stubKite(page, stub);
  await useHoldingsSession(page);

  const failure = page.getByRole('alert');
  await page.goto('/stocks/kite-callback?status=cancelled&account=a1&state=x');
  await expect(failure).toContainText('Could not sync from Zerodha');
  await expect(failure).toContainText('cancelled');
  await expect(page).toHaveURL(/\/stocks\/kite-callback$/);

  // The login comes back with a state this tab never issued.
  await page.goto('/stocks/india');
  await page.getByRole('button', { name: 'Sync from Kite' }).click();
  const sync = page.getByRole('dialog', { name: 'Sync from Kite' });
  await chooseOption(sync.getByRole('combobox', { name: 'Zerodha account' }), 'Sample Two');
  await expect(sync.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Me');
  await sync.getByRole('button', { name: 'Continue to Zerodha' }).click();
  await expect(failure).toContainText('not started from this tab');
  await expect(page).not.toHaveURL(/request_token/);
  expect(stub.calls.some((call) => call.includes('/holdings'))).toBe(false);

  await failure.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL(/\/stocks\/india$/);
  await expect(page.getByRole('dialog', { name: 'Sync from Kite' })).toBeVisible();
});
