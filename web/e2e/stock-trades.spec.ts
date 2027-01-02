import type { Page, TestInfo } from '@playwright/test';
import {
  adminInsert,
  adminSelect,
  adminUpsert,
  animationsDone,
  choosePortfolio,
  closeToasts,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  expectRequiredLabels,
  HOLDINGS_EMAIL,
  isMobile,
  pickDate,
  screenshot,
  seedPortfolios,
  statCard,
  test,
  useHoldingsSession,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

/** A date in local time, as the app counts days. */
const daysAgo = (days: number) => {
  const date = new Date();
  date.setDate(date.getDate() - days);
  const part = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`;
};
const dayFirst = (iso: string) => iso.split('-').reverse().join('-');
const HEADER = 'segment,tradingsymbol,quantity,price,order_execution_time,trade_type';
const YEAR_DAYS = 365;
const YEAR = daysAgo(YEAR_DAYS);

async function seedStocks() {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Family']);
  await adminUpsert('stock_price_latest', [
    { market: 'IN', symbol: 'E2ETRA', close: 125, price_date: daysAgo(0), prev_close: 120 },
    { market: 'IN', symbol: 'E2ETRB', close: 200, price_date: daysAgo(0), prev_close: 200 },
  ]);
  const holding = (symbol: string, quantity: number, invested: number) => ({
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    market: 'IN',
    currency: 'INR',
    symbol,
    quantity,
    invested,
  });
  await adminInsert('stock_holdings', [holding('E2ETRA', 10, 1000), holding('E2ETRB', 5, 500)]);
  return { ownerId, ids };
}

const tab = (page: Page, name: string) =>
  page.getByRole('tablist', { name: 'Indian stocks' }).getByRole('tab', { name, exact: true });
/** The list on phones, or the table. */
const list = (page: Page, testInfo: TestInfo, name: string) =>
  page.getByRole(isMobile(testInfo) ? 'list' : 'table', { name, exact: true });
const rowsOf = (page: Page, testInfo: TestInfo) =>
  list(page, testInfo, 'Indian stock trades').getByRole('button', { name: /Edit E2E/ });

test('stock trades: import a CSV, see XIRR and share warnings, and import it again', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const project = testInfo.project.name;
  const { ownerId } = await seedStocks();
  const saved = () => adminSelect('stock_trades', { owner_id: `eq.${ownerId}` });
  const holdingsBefore = await adminSelect('stock_holdings', {
    owner_id: `eq.${ownerId}`,
    order: 'symbol',
  });
  const file = [
    HEADER,
    `EQ,E2ETRA,5,100,${dayFirst(YEAR)},buy`,
    `EQ,E2ETRA,5,100,${dayFirst(YEAR)},buy`,
    // An average price, and free shares
    `EQ,E2ETRB,3,133.333333333,${dayFirst(YEAR)},buy`,
    `EQ,E2ETRB,1,0,${dayFirst(YEAR)} 09:15:30,buy`,
    `EQ,E2ETRC,10,50,${dayFirst(daysAgo(800))},buy`,
    `EQ,E2ETRC,10,60,${dayFirst(daysAgo(435))},sell`,
    `FO,E2ETRFUT,1,1,${dayFirst(YEAR)},buy`,
  ];

  await useHoldingsSession(page);
  await page.goto('/stocks/india');
  await choosePortfolio(page, 'Me');
  await expect(statCard(page, 'Current value')).toContainText('₹2,250');
  await expect(statCard(page, 'XIRR')).toContainText('—');
  await expect(page.getByText('Shares differ')).toHaveCount(0);

  await tab(page, 'Trades').click();
  await expect(page).toHaveURL(/\/stocks\/india\?view=trades$/);
  await expect(page.getByText('No trades yet.')).toBeVisible();

  const dialog = page.getByRole('dialog', { name: 'Import trades' });
  const open = async () => {
    await page.getByRole('button', { name: 'Trade actions' }).click();
    await page.getByRole('button', { name: 'Import trades CSV' }).click();
    await expect(dialog).toBeVisible();
  };
  const upload = (...lines: string[]) =>
    dialog.getByLabel('Trades CSV').setInputFiles({
      name: 'trades.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(lines.join('\n')),
    });
  const ready = dialog.getByRole('status');

  await open();
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download template' }).click();
  expect((await download).suggestedFilename()).toBe('trades-template.csv');

  // One bad row refuses the whole file
  await upload(...file, `EQ,E2ETRA,0,100,${dayFirst(YEAR)},buy`);
  await expect(dialog.getByText('CSV row 9 needs more than zero for quantity.')).toBeVisible();

  await upload(...file);
  await expect(ready).toHaveText('6 trades ready to import.');
  await expect(dialog.getByText('1 row is left out because its segment is not EQ.')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-trades-import', project);
  await dialog.getByRole('button', { name: 'Import 6 trades' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole('alert').filter({ hasText: 'Imported 6 trades into Me.' }),
  ).toBeVisible();
  await closeToasts(page);
  await expect(rowsOf(page, testInfo)).toHaveCount(6);
  const trades = await saved();
  expect(trades).toHaveLength(6);
  const prices = trades.filter((t) => t['symbol'] === 'E2ETRB').map((t) => Number(t['price']));
  expect(prices.sort((a, b) => a - b)).toEqual([0, 133.3333]);

  // The same file with one more identical fill: only that fill is new
  await open();
  await upload(...file, file[1]);
  await expect(ready).toHaveText('1 trade ready to import. 6 not ticked.');
  await expect(dialog.getByRole('checkbox', { name: /^Import E2ETRA/ }).last()).toBeChecked();
  await upload(...file);
  await expect(ready).toHaveText('0 trades ready to import. 6 not ticked.');
  await dialog.getByRole('button', { name: 'Import trades' }).click();
  await expect(dialog.getByText('Tick at least one trade to import.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toBeHidden();

  // The broker's longer layout adds its IDs to the trades saved without them
  const tradebook = [
    'segment,tradingsymbol,client_id,instrument_id,exchange,quantity,price,order_execution_time,trade_id,order_id,pledged,trade_type,external_trade_type',
    ...file.slice(1, 7).map((line, i) => {
      const [segment, symbol, quantity, price, time, side] = line.split(',');
      return `${segment},${symbol},ZZ0000,a1b2c3,BSE,${quantity},${price},${time},${i + 1},100000000000000000${i},false,${side},`;
    }),
  ];
  await open();
  await upload(...tradebook);
  await expect(ready).toContainText('Order and trade IDs will be added to 6 saved trades.');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-trades-import-ids', project);
  await dialog.getByRole('button', { name: 'Add IDs to 6 trades' }).click();
  await expect(dialog).toBeHidden();
  await closeToasts(page);
  const withIds = await saved();
  expect(withIds.map((t) => t['id']).sort()).toEqual(trades.map((t) => t['id']).sort());
  expect(withIds.map((t) => t['order_id']).sort()).toEqual(
    [0, 1, 2, 3, 4, 5].map((i) => `100000000000000000${i}`),
  );
  expect(withIds.every((t) => t['instrument_id'] === 'a1b2c3')).toBe(true);
  expect(JSON.stringify(withIds)).not.toContain('ZZ0000');
  await open();
  await upload(...tradebook);
  await expect(ready).toHaveText('0 trades ready to import. 6 not ticked.');
  // None of these is saved: two trades with equal IDs and values, and two sharing only an ID
  const row = (symbol: string, id: string) =>
    `EQ,${symbol},ZZ0000,a1b2c3,BSE,1,10,${dayFirst(YEAR)},${id},${id},false,buy,`;
  await upload(
    tradebook[0],
    row('E2ETRX', '77'),
    row('E2ETRX', '77'),
    row('E2ETRY', '0'),
    row('E2ETRZ', '0'),
  );
  await expect(ready).toHaveText('4 trades ready to import.');
  await expect(dialog.getByText('Already saved', { exact: true })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await dialog.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toBeHidden();

  // Holdings: 10 x 100 a year ago is worth 1,250 today; E2ETRB is one share short
  await tab(page, 'Holdings').click();
  const holdings = list(page, testInfo, 'Indian stocks');
  await expect(holdings).toContainText('+25.00%');
  await expect(
    holdings.getByLabel(/Trades add up to 4 shares, holdings have 5\./).first(),
  ).toBeVisible();
  // Sold stocks count too: -1000 and +1250 a year apart, -500 and +600 a year apart
  await expect(statCard(page, 'XIRR')).toContainText(/\+2\d\.\d\d%/);
  await expect(statCard(page, 'XIRR')).toContainText('1 stock left out');
  await expect(
    statCard(page, 'XIRR').getByRole('button', { name: /different share counts: E2ETRB\./ }),
  ).toBeVisible();
  await expect(statCard(page, 'Current value')).toContainText('₹2,250');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-trades-holdings', project);
  expect(
    await adminSelect('stock_holdings', { owner_id: `eq.${ownerId}`, order: 'symbol' }),
  ).toEqual(holdingsBefore);

  // Another portfolio has none of these
  await choosePortfolio(page, 'Family');
  await expect(page.getByRole('heading', { name: 'No stocks yet' })).toBeVisible();
  await tab(page, 'Trades').click();
  await expect(page.getByText('No trades yet.')).toBeVisible();
});

test('stock trades: add, edit, filter and delete', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const mobile = isMobile(testInfo);
  const { ownerId, ids } = await seedStocks();
  await adminInsert(
    'stock_trades',
    [
      ['E2ETRA', YEAR, 'buy', 10, 100],
      ['E2ETRC', daysAgo(800), 'buy', 10, 50],
      ['E2ETRC', daysAgo(435), 'sell', 10, 60],
    ].map(([symbol, entry_date, side, quantity, price]) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      symbol,
      entry_date,
      side,
      quantity,
      price,
    })),
  );
  await useHoldingsSession(page);
  await page.goto('/stocks/india?view=trades');
  await expect(tab(page, 'Trades')).toHaveAttribute('aria-selected', 'true');
  await expect(rowsOf(page, testInfo)).toHaveCount(3);
  await page.reload();
  await expect(rowsOf(page, testInfo)).toHaveCount(3);

  // The count has a reason for the stock that is held without trades
  await statCard(page, 'XIRR')
    .getByRole('button', { name: /^Left out of XIRR/ })
    .click();
  const leftOut = page.getByRole('dialog', { name: 'Left out of XIRR' });
  await expect(leftOut).toContainText('In your holdings, but no trades: E2ETRB (Me).');
  await leftOut.getByRole('button', { name: 'Close' }).click();
  await expect(leftOut).toBeHidden();

  // Bonus shares: a buy at price 0
  await page.getByRole('button', { name: 'Trade actions' }).click();
  await page.getByRole('button', { name: 'Add trade' }).click();
  const add = page.getByRole('dialog', { name: 'Add trade' });
  await expectRequiredLabels(add, [
    'trade-portfolio',
    'trade-symbol',
    'trade-date',
    'trade-quantity',
    'trade-price',
  ]);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Enter the symbol.')).toBeVisible();
  await expect(add.locator('#trade-portfolio')).toHaveText('Me');
  await add.getByLabel('Symbol', { exact: true }).fill('e2etrb');
  await pickDate(page, add.getByLabel('Date'), daysAgo(40));
  await add.getByLabel('Quantity').fill('5');
  await add.getByLabel('Price (₹)').fill('0');
  await animationsDone(page);
  await screenshot(page, 'stock-trades-add', testInfo.project.name);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await closeToasts(page);
  await expect(rowsOf(page, testInfo)).toHaveCount(4);
  const filters = { owner_id: `eq.${ownerId}`, symbol: 'eq.E2ETRB' };
  expect(await adminSelect('stock_trades', filters)).toMatchObject([
    { entry_date: daysAgo(40), side: 'buy', quantity: 5, price: 0, portfolio_id: ids['Me'] },
  ]);

  // Edit from the keyboard, then delete
  const row = page.getByRole('button', { name: /Edit E2ETRB buy/ });
  await row.press('Enter');
  const edit = page.getByRole('dialog', { name: 'Edit trade' });
  await expect(edit.getByLabel('Quantity')).toHaveValue('5');
  await edit.getByLabel('Quantity').fill('4');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await closeToasts(page);
  await expect
    .poll(async () => (await adminSelect('stock_trades', filters))[0]['quantity'])
    .toBe(4);
  await row.click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await expect(edit.getByText('Delete this trade?')).toBeVisible();
  await edit.getByRole('button', { name: 'Delete' }).last().click();
  await expect(edit).toBeHidden();
  await closeToasts(page);
  await expect(rowsOf(page, testInfo)).toHaveCount(3);

  // Totals follow the search
  await page.getByRole('searchbox', { name: 'Search trades' }).fill('e2etrc');
  await expect(rowsOf(page, testInfo)).toHaveCount(2);
  const totals = mobile
    ? page.getByRole('region', { name: 'Trade totals' })
    : list(page, testInfo, 'Indian stock trades').locator('tfoot');
  await expect(totals).toContainText('Total (2)');
  await expect(totals).toContainText('₹500');
  await expect(totals).toContainText('₹600');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-trades-list', testInfo.project.name);
});

test('stock trades: holdings still work when trades cannot load', async ({ page }) => {
  await seedStocks();
  await page.route('**/rest/v1/stock_trades*', (route) => route.fulfill({ status: 500, json: {} }));
  await useHoldingsSession(page);
  await page.goto('/stocks/india');
  await expect(statCard(page, 'Current value')).toContainText('₹2,250');
  await expect(statCard(page, 'XIRR')).toContainText('—');
  await tab(page, 'Trades').click();
  await expect(page.getByText('Could not load your trades')).toBeVisible();
});

test('stock trades: a renamed stock counts as one by its instrument ID', async ({
  page,
}, testInfo) => {
  const { ownerId, ids } = await seedStocks();
  await adminInsert(
    'stock_trades',
    [
      ['E2ETRA', YEAR, 6],
      ['E2ETRO', daysAgo(800), 4],
    ].map(([symbol, entry_date, quantity]) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      symbol,
      entry_date,
      side: 'buy',
      quantity,
      price: 100,
      instrument_id: 'a1b2c3',
    })),
  );
  await useHoldingsSession(page);
  await page.goto('/stocks/india?view=trades');
  await expect(rowsOf(page, testInfo)).toHaveCount(2);
  const trades = list(page, testInfo, 'Indian stock trades');
  await expect(trades.getByText('Traded as E2ETRO')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-trades-renamed', testInfo.project.name);

  // 4 + 6 are the 10 shares held, so only E2ETRB, which has no trades, is left out
  await expect(
    statCard(page, 'XIRR').getByRole('button', {
      name: 'Left out of XIRR: In your holdings, but no trades: E2ETRB (Me).',
    }),
  ).toBeVisible();
});

test('stock trades: map a trade symbol to a holding, then undo it', async ({ page }, testInfo) => {
  const { ownerId, ids } = await seedStocks();
  await adminInsert('stock_trades', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      symbol: 'E2ETRO',
      entry_date: YEAR,
      side: 'buy',
      quantity: 10,
      price: 100,
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/stocks/india?view=trades');
  const trades = list(page, testInfo, 'Indian stock trades');
  await expect(rowsOf(page, testInfo)).toHaveCount(1);
  await expect(statCard(page, 'XIRR')).toContainText('—');

  await page.getByRole('button', { name: 'Trade actions' }).click();
  await page.getByRole('button', { name: 'Map symbols' }).click();
  const mappings = page.getByRole('dialog', { name: 'Map symbols' });
  await expect(mappings.getByText('No mappings yet.')).toBeVisible();
  await mappings.getByRole('button', { name: 'Add mapping' }).click();
  const form = page.getByRole('dialog', { name: 'Add mapping' });
  await form.getByRole('combobox', { name: 'Trade symbol' }).fill('e2etro');
  await page.getByRole('option', { name: 'E2ETRO' }).click();
  await form.getByRole('combobox', { name: 'Holding symbol' }).fill('e2etra');
  await page.getByRole('option', { name: 'E2ETRA' }).click();
  await screenshot(page, 'stock-trades-map-form', testInfo.project.name);
  await form.getByRole('button', { name: 'Save' }).click();

  const edit = mappings.getByRole('button', { name: 'Edit mapping E2ETRO' });
  await expect(edit).toBeVisible();
  await expectNoHorizontalScroll(page);
  await closeToasts(page);
  await screenshot(page, 'stock-trades-map-list', testInfo.project.name);
  await mappings.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(trades.getByText('Traded as E2ETRO')).toBeVisible();
  await expect(statCard(page, 'XIRR')).toContainText('+25');

  // The trade itself keeps its symbol, so deleting the mapping brings it back.
  await page.getByRole('button', { name: 'Trade actions' }).click();
  await page.getByRole('button', { name: 'Map symbols' }).click();
  await edit.click();
  const editing = page.getByRole('dialog', { name: 'Edit mapping' });
  await editing.getByRole('button', { name: 'Delete' }).click();
  await editing.getByRole('button', { name: 'Delete' }).click();
  await expect(mappings.getByText('No mappings yet.')).toBeVisible();
  await closeToasts(page);
  await mappings.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(trades.getByText('Traded as E2ETRO')).toHaveCount(0);
  await expect(statCard(page, 'XIRR')).toContainText('—');
});

test('stock trades: the Sold tab lists fully sold stocks with their returns', async ({
  page,
}, testInfo) => {
  const { ownerId, ids } = await seedStocks();
  const row = (symbol: string, days: number, side: string, quantity: number, price: number) => ({
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    symbol,
    entry_date: daysAgo(days),
    side,
    quantity,
    price,
  });
  const many = Array.from({ length: 25 }, (_, i) => `E2ETRS${i + 10}`);
  await adminInsert('stock_trades', [
    row('E2ETRC', 800, 'buy', 10, 50),
    row('E2ETRC', 435, 'sell', 10, 60),
    row('E2ETRD', 800, 'buy', 10, 50),
    row('E2ETRD', 400, 'sell', 10, 40),
    row('E2ETRA', YEAR_DAYS, 'buy', 10, 100), // still held
    ...many.flatMap((symbol) => [row(symbol, 900, 'buy', 1, 10), row(symbol, 600, 'sell', 1, 11)]),
  ]);
  await useHoldingsSession(page);
  await page.goto('/stocks/india');
  await tab(page, 'Sold').click();
  await expect(page).toHaveURL(/\?view=sold$/);
  const sold = list(page, testInfo, 'Sold Indian stocks');
  await expect(sold.getByText('E2ETRD', { exact: true })).toBeVisible();
  await expect(sold.getByText('E2ETRA', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Total (27)')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-sold', testInfo.project.name);

  await page.getByRole('searchbox', { name: 'Search sold stocks' }).fill('E2ETRC');
  const item = sold
    .getByRole(isMobile(testInfo) ? 'listitem' : 'row')
    .filter({ hasText: 'E2ETRC' });
  await expect(item).toHaveCount(1);
  for (const text of ['₹500', '₹600', '+₹100', '20.00%']) await expect(item).toContainText(text);

  await page.reload();
  await expect(tab(page, 'Sold')).toHaveAttribute('aria-selected', 'true');
  await expect(sold.getByText('E2ETRD', { exact: true })).toBeVisible();
});
