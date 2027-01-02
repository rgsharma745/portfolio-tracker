import type { Page, Route } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminDelete,
  adminInsert,
  adminSelect,
  chooseOption,
  choosePortfolio,
  closeToasts,
  ensureUser,
  expectNoHorizontalScroll,
  isMobile,
  screenshot,
  seedPortfolios,
  setColorScheme,
  useHoldingsSession,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

const TOKEN = 'e2e-sample-token';
const PROFILE = { userId: '202', accounts: [{ status: 'OPEN', ending: '1234' }] };
const WALLET = {
  name: 'Sample Wallet',
  trading: 250,
  withdrawable: 200,
  pendingWithdrawal: 0,
  blocked: 10,
  rewards: 5,
};
const holding = (id: number, symbol: string, quantity: number) => ({
  securityId: String(100_000 + id),
  symbol,
  quantity,
  avgPrice: 20,
  invested: quantity * 20,
  updatedAt: '2026-12-20T14:00:00Z',
});
/** Twelve holdings: two pages. */
const HOLDINGS = [
  holding(1, 'E2EINDA', 1.123456789),
  holding(2, 'E2EINDB', 2.5),
  holding(3, 'E2EINDNEW', 7),
  ...Array.from({ length: 9 }, (_, i) => holding(10 + i, `E2EINDL${i}`, i + 11)),
];

/** Stubs the Worker's /api/indmoney/* routes. Change `answers` to make a route fail. */
async function stubIndmoney(page: Page) {
  const calls: string[] = [];
  const answers: Record<string, ((route: Route) => Promise<void>) | undefined> = {};
  await page.route('**/api/indmoney/*', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.split('/').pop() ?? '';
    const { token, offset } = request.postDataJSON();
    // allHeaders(): WebKit leaves Authorization out of headers().
    const auth = (await request.allHeaders())['authorization'] ?? '';
    calls.push(
      `${request.method()} ${path} ${offset ?? '-'} ${token === TOKEN} ${/^Bearer \S+$/.test(auth)}`,
    );
    const answer = answers[path];
    if (answer) return answer(route);
    if (path === 'sign-in') return route.fulfill({ json: { token: TOKEN } });
    if (path === 'profile') return route.fulfill({ json: PROFILE });
    if (path === 'wallet') return route.fulfill({ json: { wallets: [WALLET] } });
    const next = offset + 10;
    return route.fulfill({
      json: {
        holdings: HOLDINGS.slice(offset, next),
        nextOffset: next < HOLDINGS.length ? next : null,
      },
    });
  });
  return { calls, answers };
}

async function seed(): Promise<string> {
  const owner = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(owner, ['Me', 'Family']);
  const row = { owner_id: owner, portfolio_id: ids['Me'], currency: 'USD', market: 'US' };
  const position = (symbol: string, quantity: string) => ({
    ...row,
    symbol,
    quantity,
    invested: 40,
  });
  await adminInsert('foreign_holdings', [
    position('E2EINDA', '1.123456789'),
    position('E2EINDB', '2'),
    position('E2EINDSOLD', '4'),
    ...Array.from({ length: 9 }, (_, i) => position(`E2EINDL${i}`, String(i + 11))),
  ]);
  await adminInsert('foreign_wallet_movements', [
    {
      owner_id: owner,
      portfolio_id: ids['Me'],
      entry_date: '2026-12-01',
      side: 'deposit',
      inr_amount: 27000,
      exchange_rate: 90,
      amount: 300,
    },
  ]);
  return owner;
}

async function openSync(page: Page) {
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await page.getByRole('button', { name: 'Sync from INDmoney' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sync from INDmoney' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Choosing a portfolio saves the choice in the background; wait, so it is not seen as a change. */
const portfolioChoiceSaved = (owner: string) =>
  expect
    .poll(() => adminSelect('settings', { owner_id: `eq.${owner}`, key: 'eq.portfolio_scope' }))
    .toHaveLength(1);

const records = async (owner: string) => {
  const filter = { owner_id: `eq.${owner}`, order: 'id' };
  return Promise.all(
    ['foreign_holdings', 'foreign_wallet_movements', 'foreign_trades', 'settings'].map((table) =>
      adminSelect(table, table === 'settings' ? { owner_id: filter.owner_id } : filter),
    ),
  );
};

test('US stocks: compare an INDmoney account without changing anything', async ({
  page,
}, testInfo) => {
  const owner = await seed();
  const { calls } = await stubIndmoney(page);
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await choosePortfolio(page, 'All');
  await portfolioChoiceSaved(owner);
  const before = await records(owner);

  const dialog = await openSync(page);
  const connect = dialog.getByRole('button', { name: 'Connect' });
  await connect.click();
  await expect(dialog.getByRole('alert')).toContainText('Choose a portfolio.');
  await chooseOption(dialog.getByRole('combobox', { name: 'Portfolio' }), 'Me');
  await connect.click();
  await expect(dialog.getByRole('alert')).toContainText('Paste the access token');
  expect(calls).toEqual([]);
  await dialog.getByLabel('Access token').fill(TOKEN);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'indmoney-token', testInfo.project.name);
  await connect.click();

  // The account is shown before any holding is read.
  await expect(dialog.getByRole('heading', { name: 'INDmoney user 202' })).toBeVisible();
  await expect(dialog).toContainText('Account ending 1234 · Open');
  await expect(dialog).toContainText('Compared with portfolio Me');
  expect(calls).toEqual(['POST profile - true true']);
  await screenshot(page, 'indmoney-account', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Compare' }).click();

  await expect(dialog).toContainText('13 rows compared. 10 with the same shares, 3 to review.');
  const list = dialog.getByRole(isMobile(testInfo) ? 'list' : 'table', {
    name: 'INDmoney comparison',
  });
  const row = (symbol: string) =>
    list.getByRole(isMobile(testInfo) ? 'listitem' : 'row').filter({
      has: page.getByText(symbol, { exact: true }),
    });
  await expect(row('E2EINDA')).toContainText('Matches');
  await expect(row('E2EINDA')).toContainText('1.123456789');
  await expect(row('E2EINDB')).toContainText('Shares differ');
  await expect(row('E2EINDB')).toContainText('INDmoney has 0.5 more.');
  await expect(row('E2EINDNEW')).toContainText('Only in INDmoney');
  await expect(row('E2EINDSOLD')).toContainText('Only in tracker');
  await expect(dialog).toContainText('another broker');
  // The holdings can be kept beside the trades, and never replace them.
  await expect(dialog).toContainText('Your trades are not changed.');
  await expect(dialog).toContainText('Not in INDmoney: E2EINDSOLD');
  await expect(dialog.getByRole('button', { name: 'Save sync' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: /Import/ })).toHaveCount(0);
  const cash = dialog.getByRole('region', { name: 'USD cash' });
  await expect(cash).toContainText(/Wallet balance in tracker\s*\$300\.00/);
  await expect(cash).toContainText(/Trading cash\s*\$250\.00/);
  await expect(cash).toContainText(/Withdrawable cash\s*\$200\.00/);
  await expectNoHorizontalScroll(page);
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await screenshot(page, `indmoney-result-${theme}`, testInfo.project.name);
  }
  await cash.scrollIntoViewIfNeeded();
  await screenshot(page, 'indmoney-cash', testInfo.project.name);

  calls.length = 0;
  await dialog.getByRole('button', { name: 'Refresh' }).click();
  // Polled: the previous result can still be on screen just after the click.
  await expect
    .poll(() => [...calls].sort())
    .toEqual([
      'POST holdings 0 true true',
      'POST holdings 10 true true',
      'POST wallet - true true',
    ]);
  await expect(dialog).toContainText('13 rows compared.');

  // The token is kept nowhere, and is gone when the dialog opens again.
  const stored = await page.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, location.href]),
  );
  expect(stored).not.toContain(TOKEN);
  await dialog.getByRole('button', { name: 'Go to Trades' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('region', { name: 'US Trades', exact: true })).toBeVisible();
  expect(await records(owner)).toEqual(before);
  await page.getByRole('tab', { name: 'Holdings', exact: true }).click();
  await openSync(page);
  await expect(dialog.getByLabel('Access token')).toHaveValue('');
});

test('US stocks: keep an INDmoney sync beside the trades and switch between them', async ({
  page,
}, testInfo) => {
  const owner = await seed();
  await stubIndmoney(page);
  // A fixed rate, because the real row is shared with other tests.
  await page.route('**/rest/v1/fx_latest*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const fixed = { pair: 'USDINR', rate: 90, rate_date: '2026-12-20', is_manual: false };
    await route.fulfill({ response, json: Array.isArray(body) ? [fixed] : fixed });
  });
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await choosePortfolio(page, 'Me');
  await portfolioChoiceSaved(owner);
  const before = await records(owner);
  const sources = page.getByRole('group', { name: 'Holdings from' });
  await expect(sources).toHaveCount(0);

  const dialog = await openSync(page);
  const compare = async () => {
    await dialog.getByLabel('Access token').fill(TOKEN);
    await dialog.getByRole('button', { name: 'Connect' }).click();
    await dialog.getByRole('button', { name: 'Compare' }).click();
  };
  await compare();
  await expect(dialog).toContainText('Saving makes your totals use $250.00');
  await dialog.getByRole('button', { name: 'Save sync' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Saved 12 holdings from INDmoney for Me.')).toBeVisible();
  await closeToasts(page);

  const holdings = page.getByRole('region', { name: 'Holdings', exact: true });
  const wallet = page.locator('app-stat-card').filter({ hasText: 'Wallet balance' });
  const indmoney = sources.getByRole('button', { name: 'INDmoney' });
  const trades = sources.getByRole('button', { name: 'From trades' });
  await expect(indmoney).toHaveAttribute('aria-pressed', 'true');
  // The stocks that differ are behind an icon beside the switch.
  const differs = page.getByRole('button', { name: /^Shares differ: / });
  const details = page.getByRole('dialog', { name: 'Shares differ' });
  await expect(details).toHaveCount(0);
  await differs.click();
  await expect(details).toContainText(
    'Shares differ between INDmoney and your trades: E2EINDB, E2EINDNEW, E2EINDSOLD.',
  );
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'us-source-differs', testInfo.project.name);
  await details.getByRole('button', { name: 'Close' }).click();
  await expect(details).toBeHidden();
  await expect(differs).toBeFocused();
  await expect(wallet).toContainText('$250.00');
  await expect(holdings).toContainText('E2EINDNEW');
  await expect(holdings).not.toContainText('E2EINDSOLD');
  await expect(holdings.getByRole('button', { name: /^Edit/ })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await screenshot(page, `us-source-indmoney-${theme}`, testInfo.project.name);
  }

  await trades.click();
  await expect(page.getByText('Not in your totals, which use INDmoney.')).toBeVisible();
  await expect(wallet).toContainText('$300.00');
  await expect(holdings).toContainText('E2EINDSOLD');
  await expect(holdings).not.toContainText('E2EINDNEW');
  await expectNoHorizontalScroll(page);
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await screenshot(page, `us-source-trades-${theme}`, testInfo.project.name);
  }
  for (const name of ['Wallet', 'Trades']) {
    await page.getByRole('tab', { name, exact: true }).click();
    await expectNoHorizontalScroll(page);
    await screenshot(page, `us-source-tab-${name.toLowerCase()}`, testInfo.project.name);
  }
  // The trades and wallet entries are as they were.
  expect(await records(owner)).toEqual(before);

  // Overview counts INDmoney's cash ($250 at ₹90), not the $300 in the wallet entries.
  await page.goto('/overview');
  await expect(page.locator('main')).toContainText('22,500');
  await expect(page.locator('main')).not.toContainText('27,000');

  // Deleting the sync is the way back to the trades.
  await page.goto('/stocks/us');
  await expect(sources).toBeVisible();
  await openSync(page);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toContainText('Totals will use your trades.');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'indmoney-delete-sync', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(sources).toHaveCount(0);
  await expect(wallet).toContainText('$300.00');
  await expect(holdings).toContainText('E2EINDSOLD');
  expect(await records(owner)).toEqual(before);
});

test('US stocks: shares that look the same in both views show no warning', async ({ page }) => {
  const owner = await seed();
  const [me] = await adminSelect('portfolios', { owner_id: `eq.${owner}`, name: 'eq.Me' });
  const own = { owner_id: owner, portfolio_id: me['id'] };
  const synced = (symbol: string, quantity: string) => ({
    ...own,
    symbol,
    quantity,
    avg_price: 20,
    invested: 40,
  });
  await adminInsert('us_syncs', [{ ...own, cash: 300 }]);
  await adminInsert('us_sync_holdings', [
    // The trades hold 1.123456789: both views show 1.1235.
    synced('E2EINDA', '1.12346'),
    synced('E2EINDB', '2'),
    synced('E2EINDSOLD', '4'),
    ...Array.from({ length: 9 }, (_, i) => synced(`E2EINDL${i}`, String(i + 11))),
  ]);
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await expect(page.getByRole('group', { name: 'Holdings from' })).toBeVisible();
  const holdings = page.getByRole('region', { name: 'Holdings', exact: true });
  await expect(holdings).toContainText('E2EINDA');
  const differs = page.getByRole('button', { name: /^Shares differ: / });
  await expect(differs).toHaveCount(0);

  // A gap that shows brings the warning back, for that stock only.
  await adminDelete('us_sync_holdings', { portfolio_id: `eq.${me['id']}`, symbol: 'eq.E2EINDB' });
  await adminInsert('us_sync_holdings', [synced('E2EINDB', '2.001')]);
  await page.reload();
  await expect(differs).toHaveAccessibleName(/your trades: E2EINDB\. Sync again/);
});

test('US stocks: import INDmoney holdings into a portfolio without trades', async ({
  page,
}, testInfo) => {
  const owner = await seed();
  const [family] = await adminSelect('portfolios', {
    owner_id: `eq.${owner}`,
    name: 'eq.Family',
  });
  const earlier = (symbol: string, quantity: number) => ({
    owner_id: owner,
    portfolio_id: family['id'],
    market: 'US',
    currency: 'USD',
    symbol,
    quantity,
    avg_price: 10,
    invested: quantity * 10,
  });
  await adminInsert('stock_holdings', [
    earlier('E2EINDA', 1),
    earlier('E2EINDSOLD', 4),
    earlier('E2EINDKEEP', 3),
  ]);
  await stubIndmoney(page);
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await choosePortfolio(page, 'Family');
  const dialog = await openSync(page);
  await dialog.getByLabel('Access token').fill(TOKEN);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await dialog.getByRole('button', { name: 'Compare' }).click();

  await expect(dialog.getByRole('heading', { name: 'Holdings in INDmoney (12)' })).toBeVisible();
  await expect(dialog).toContainText('12 holdings ready to import.');
  const list = dialog.getByRole(isMobile(testInfo) ? 'list' : 'table', {
    name: 'INDmoney comparison',
  });
  const row = (symbol: string) =>
    list.getByRole(isMobile(testInfo) ? 'listitem' : 'row').filter({
      has: page.getByText(symbol, { exact: true }),
    });
  await expect(row('E2EINDNEW')).toContainText('New');
  await expect(row('E2EINDA')).toContainText('Shares differ');
  await expect(row('E2EINDSOLD')).toHaveCount(0);
  await dialog.getByRole('checkbox', { name: 'Import E2EINDB' }).uncheck();
  await expect(dialog).toContainText('11 holdings ready to import. 1 not ticked.');
  await expectNoHorizontalScroll(page);
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await screenshot(page, `indmoney-import-${theme}`, testInfo.project.name);
  }
  await expect(dialog).toContainText('Importing sets the wallet balance to $250.00');
  const missing = dialog.getByRole('region', { name: 'Missing from INDmoney (2)' });
  await missing
    .getByRole('listitem')
    .filter({ hasText: 'E2EINDSOLD' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await dialog.getByText('Importing sets the wallet balance').scrollIntoViewIfNeeded();
  await screenshot(page, 'indmoney-import-missing', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Import and delete (1)' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByText(
      'Imported 11 holdings from INDmoney into Family. Left out 1. Deleted 1 holding. Wallet balance is now $250.00.',
    ),
  ).toBeVisible();

  const saved = await adminSelect('stock_holdings', {
    portfolio_id: `eq.${family['id']}`,
    order: 'symbol',
  });
  expect(saved.map((holding) => holding['symbol'])).toEqual([
    'E2EINDA',
    'E2EINDKEEP',
    ...Array.from({ length: 9 }, (_, i) => `E2EINDL${i}`),
    'E2EINDNEW',
  ]);
  expect(saved[0]).toMatchObject({ quantity: 1.123456789, avg_price: 20, currency: 'USD' });

  const [{ us_cash }] = await adminSelect('portfolios', { id: `eq.${family['id']}` });
  expect(us_cash).toBe(250);

  // Read again: every decimal was kept, so the saved shares match.
  await closeToasts(page);
  await expect(page.locator('app-stat-card').filter({ hasText: 'Wallet balance' })).toContainText(
    '$250.00',
  );
  await screenshot(page, 'indmoney-imported', testInfo.project.name);
  await openSync(page);
  await dialog.getByLabel('Access token').fill(TOKEN);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(row('E2EINDA')).toContainText('Matches');

  // The trade history later replaces them through a fresh start.
  await dialog.getByRole('button', { name: 'Go to Trades' }).click();
  await page.getByRole('button', { name: 'Ledger actions' }).click();
  await expect(page.getByRole('button', { name: 'Start fresh with a US ledger' })).toBeVisible();
});

test('US stocks: failed and partial INDmoney answers never look like sold holdings', async ({
  page,
}, testInfo) => {
  await seed();
  const { answers } = await stubIndmoney(page);
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await choosePortfolio(page, 'Me');
  const dialog = await openSync(page);
  // The portfolio selected on the page is the one synced, so the dialog does not ask.
  await expect(dialog).toContainText('Syncing into Me');
  await expect(dialog.getByRole('combobox', { name: 'Portfolio' })).toHaveCount(0);

  const fail = (message: string) => (route: Route) =>
    route.fulfill({ status: 400, json: { status: 'error', message } });
  answers['profile'] = fail('INDmoney did not accept the token.');
  await dialog.getByLabel('Access token').fill(TOKEN);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog.getByRole('alert')).toContainText('did not accept the token');
  answers['profile'] = undefined;
  await dialog.getByRole('button', { name: 'Connect' }).click();

  // The second page fails: the first ten holdings are not compared, and the cash still shows.
  answers['holdings'] = (route) =>
    route.request().postDataJSON().offset
      ? fail('INDmoney sent incomplete data.')(route)
      : route.fulfill({ json: { holdings: HOLDINGS.slice(0, 10), nextOffset: 10 } });
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog.getByRole('alert')).toContainText('incomplete data');
  await expect(dialog).not.toContainText('Only in tracker');
  await expect(dialog).toContainText('Trading cash');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'indmoney-partial', testInfo.project.name);

  // No holdings and no wallet: unknown, not sold and not zero.
  answers['holdings'] = (route) => route.fulfill({ json: { holdings: [], nextOffset: null } });
  answers['wallet'] = (route) => route.fulfill({ json: { wallets: [] } });
  const refresh = dialog.getByRole('button', { name: 'Refresh' });
  await refresh.click();
  await expect(dialog).toContainText('INDmoney returned no holdings');
  await expect(dialog).toContainText('the cash balance is unknown');
  await expect(dialog).not.toContainText('Only in tracker');
  await expect(dialog).not.toContainText('$0.00');

  // A rate limit is waited out; while it loads, no old figures show.
  let limited = true;
  answers['wallet'] = undefined;
  answers['holdings'] = (route) => {
    if (!limited) return route.fulfill({ json: { holdings: HOLDINGS, nextOffset: null } });
    limited = false;
    return route.fulfill({ status: 429, headers: { 'Retry-After': '1' }, json: {} });
  };
  await refresh.click();
  await expect(dialog).toContainText('Reading holdings and cash.');
  await expect(dialog).not.toContainText('INDmoney returned no holdings');
  await expect(dialog).toContainText('13 rows compared.');

  await dialog.getByRole('button', { name: 'Change account' }).click();
  await expect(dialog.getByLabel('Access token')).toHaveValue('');
  await expect(dialog.getByLabel('Access token')).toBeFocused();
});

test('US stocks: sign in to INDmoney with the MPIN and an authenticator code', async ({
  page,
}, testInfo) => {
  const owner = await seed();
  const [me] = await adminSelect('portfolios', { owner_id: `eq.${owner}`, name: 'eq.Me' });
  await adminInsert('indmoney_accounts', [
    { owner_id: owner, portfolio_id: me['id'], client_id: 'sample-client' },
  ]);
  const { calls, answers } = await stubIndmoney(page);
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await choosePortfolio(page, 'Family');
  const dialog = await openSync(page);

  // Only the portfolio with a saved Client ID asks for the codes.
  const portfolio = dialog.getByRole('combobox', { name: 'Portfolio' });
  await expect(dialog).toContainText('Syncing into Family');
  await expect(dialog.getByLabel('Access token')).toBeVisible();
  await expect(dialog).toContainText('Settings › Connections');
  await screenshot(page, 'indmoney-no-client-id', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();

  // Under All, the only portfolio with a Client ID is used without asking.
  await choosePortfolio(page, 'All');
  await openSync(page);
  await expect(dialog).toContainText('Syncing into Me');
  await expect(dialog).toContainText('without a saved Client ID');
  await expect(portfolio).toHaveCount(0);
  const mpin = dialog.getByLabel('MPIN', { exact: true });
  const code = dialog.getByLabel('Authenticator code');
  await expect(mpin).toHaveAttribute('type', 'password');
  await expect(dialog.getByLabel('Access token')).toHaveCount(0);

  // A refused code is sent once, and its field is cleared.
  answers['sign-in'] = (route) =>
    route.fulfill({ status: 400, json: { message: 'INDmoney did not accept the code.' } });
  await mpin.fill('1234');
  await code.fill('123 456');
  await expectNoHorizontalScroll(page);
  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    await screenshot(page, `indmoney-codes-${theme}`, testInfo.project.name);
  }
  const connect = dialog.getByRole('button', { name: 'Connect' });
  await connect.click();
  await expect(dialog.getByRole('alert')).toContainText('did not accept the code');
  await expect(code).toHaveValue('');
  expect(calls).toEqual(['POST sign-in - false true']);

  answers['sign-in'] = undefined;
  // The live profile has a status and no account number.
  answers['profile'] = (route) =>
    route.fulfill({ json: { userId: '202', accounts: [{ status: 'OPEN', ending: null }] } });
  await code.fill('654321');
  const sent = page.waitForRequest('**/api/indmoney/sign-in');
  await connect.click();
  expect((await sent).postDataJSON()).toEqual({
    portfolio: me['id'],
    mpin: '1234',
    totp: '654321',
  });
  await expect(dialog.getByRole('heading', { name: 'INDmoney user 202' })).toBeVisible();
  await expect(dialog).toContainText('Status: Open');
  await screenshot(page, 'indmoney-account-live', testInfo.project.name);
  expect(calls.slice(1)).toEqual(['POST sign-in - false true', 'POST profile - true true']);

  // Another portfolio can be another person's account: what was typed is cleared.
  await dialog.getByRole('button', { name: 'Change account' }).click();
  await mpin.fill('1234');
  await code.fill('123456');

  // Nothing typed is left, and a token can still be pasted.
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await openSync(page);
  await expect(mpin).toHaveValue('');
  await expect(code).toHaveValue('');
  await dialog.getByRole('button', { name: 'Paste an access token instead' }).click();
  await expect(dialog.getByLabel('Access token')).toBeFocused();
  await expect(dialog.getByLabel('Access token')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Use MPIN and code instead' }).click();
  await expect(mpin).toBeFocused();
});

test('US stocks: under All, INDmoney sync offers only portfolios with a Client ID', async ({
  page,
}, testInfo) => {
  const owner = await seed();
  const portfolios = await adminSelect('portfolios', { owner_id: `eq.${owner}` });
  const linked = portfolios.filter(({ name }) => ['Me', 'Family'].includes(name));
  await adminInsert('portfolios', [{ owner_id: owner, name: 'Unlinked', sort_order: 9 }]);
  await adminInsert(
    'indmoney_accounts',
    linked.map(({ id, name }) => ({ owner_id: owner, portfolio_id: id, client_id: `id-${name}` })),
  );
  await stubIndmoney(page);
  await useHoldingsSession(page);
  await page.goto('/stocks/us');
  await choosePortfolio(page, 'All');
  const dialog = await openSync(page);
  const portfolio = dialog.getByRole('combobox', { name: 'Portfolio' });
  await portfolio.click();
  await expect(page.getByRole('option')).toHaveCount(2);
  await expect(page.getByRole('option', { name: 'Unlinked' })).toHaveCount(0);
  await page.getByRole('option', { name: 'Me', exact: true }).click();
  await dialog.getByLabel('MPIN').fill('1234');
  await screenshot(page, 'indmoney-choose-linked', testInfo.project.name);

  // Another portfolio can be another INDmoney account, so what was typed is cleared.
  await chooseOption(portfolio, 'Family');
  await expect(dialog.getByLabel('MPIN')).toHaveValue('');
});
