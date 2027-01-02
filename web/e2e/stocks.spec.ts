import { reportFilters } from './support/report-filters';
import type { Locator } from '@playwright/test';
import {
  cancelAndDiscard,
  expect,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  adminSelect,
  adminUpsert,
  animationsDone,
  choosePortfolio,
  ensureUser,
  expectNoHorizontalScroll,
  previewScreenshots,
  screenshot,
  seedPortfolios,
  useHoldingsSession,
  statCard,
  isMobile,
  designPx,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });
// Each scenario seeds its worker's portfolios and uses distinct market symbols.
test.describe.configure({ mode: 'parallel' });

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
const BROKER_HEADER = 'Instrument,Qty.,Avg. cost,LTP,Invested,Cur. val,P&L,Net chg.,Day chg.';

test('stocks: preview and reimport a CSV into one Indian stock portfolio', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Family']);
  await useHoldingsSession(page);
  await page.goto('/stocks/india');
  await choosePortfolio(page, 'All');
  await expect(page.getByRole('heading', { name: 'No stocks yet' })).toBeVisible();

  const trigger = page.getByRole('button', { name: 'Import CSV' });
  const toast = (text: string) => page.getByRole('alert').filter({ hasText: text });
  const dialog = page.getByRole('dialog', { name: 'Import Indian stocks' });
  const portfolio = dialog.getByRole('combobox', { name: 'Portfolio' });
  const file = dialog.getByLabel('Holdings CSV');
  const submit = dialog.getByRole('button', { name: 'Import holdings' });
  const upload = (rows: string) =>
    file.setInputFiles({
      name: 'holdings.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(BROKER_HEADER + '\n' + rows),
    });
  await trigger.click();
  await expect(portfolio).toContainText('Choose a portfolio');
  await animationsDone(page);
  const expectCenteredPortfolio = async () => {
    const offsets = await dialog.locator('.import-portfolio').evaluate((control) => {
      const midpoint = (rect: DOMRect) => rect.top + rect.height / 2;
      const center = midpoint(control.getBoundingClientRect());
      const label = document.createRange();
      label.selectNodeContents(control.querySelector('.p-select-label')!);
      const chevron = control.querySelector('.p-select-dropdown svg')!.getBoundingClientRect();
      return [midpoint(label.getBoundingClientRect()) - center, midpoint(chevron) - center];
    });
    for (const offset of offsets) expect(Math.abs(offset)).toBeLessThanOrEqual(1.5);
  };
  await expectCenteredPortfolio();
  const [portfolioBox, fileBox] = await dialog.locator('.import-fields').evaluate((fields) =>
    ['.import-portfolio', '.import-file-picker'].map((selector) => {
      const { width, height, y } = fields.querySelector(selector)!.getBoundingClientRect();
      return { width, height, y };
    }),
  );
  expect(fileBox.height).toBeCloseTo(portfolioBox.height, 0);
  if (isMobile(testInfo)) {
    expect(fileBox.width).toBeCloseTo(portfolioBox.width, 0);
  } else {
    expect(fileBox.y).toBeCloseTo(portfolioBox.y, 0);
    expect(fileBox.width).toBeGreaterThan(portfolioBox.width);
  }
  await portfolio.click();
  const myPortfolio = page.getByRole('option', { name: 'Me', exact: true });
  await myPortfolio.click();
  await expect(myPortfolio).toBeHidden();
  await expectCenteredPortfolio();
  await upload('E2ECSV,-1,100,,100,,,,');
  await expect(dialog.getByRole('alert')).toContainText('CSV row 2');
  const validRows = 'E2ECSV,2,100,400,200,,,,\nE2EKEEP,1,40,,40,,,,\nE2EDROP,4,30,,120,,,,';
  if (isMobile(testInfo)) {
    await upload(validRows);
  } else {
    const dataTransfer = await page.evaluateHandle(
      (csv) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([csv], 'holdings.csv', { type: 'text/csv' }));
        return transfer;
      },
      BROKER_HEADER + '\n' + validRows,
    );
    await dialog.locator('.p-fileupload-content').dispatchEvent('drop', { dataTransfer });
    await dataTransfer.dispose();
  }
  await expect(dialog.getByRole('status')).toHaveText('3 holdings ready to import.');
  const preview = dialog.getByRole(isMobile(testInfo) ? 'list' : 'table', {
    name: 'Holdings preview',
  });
  await expect(preview).toContainText('E2ECSV');
  await expect(preview).toContainText('₹200.00');
  await expectNoHorizontalScroll(page);
  await submit.click();
  await expect(dialog).toBeHidden();
  await expect(toast('Imported 3 holdings into Me.')).toBeVisible();
  const actions = page.getByRole('button', { name: 'Holdings actions' });
  await expect(page.getByText('E2ECSV', { exact: true })).toBeVisible();

  await adminInsert('stock_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Family'],
      market: 'IN',
      currency: 'INR',
      symbol: 'E2ECSV',
      quantity: 9,
      invested: 99,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'US',
      currency: 'USD',
      symbol: 'E2ECSV',
      quantity: 8,
      invested: 88,
    },
  ]);
  await page.reload();
  await choosePortfolio(page, 'Me');
  await actions.click();
  await expect(
    page.getByRole('dialog', { name: 'Holdings actions' }).getByRole('button'),
  ).toHaveText([
    'Add stock',
    'Import CSV',
    'Export CSV',
    ...(isMobile(testInfo) ? ['Show compact rows'] : []),
  ]);
  await screenshot(page, 'stock-actions', testInfo.project.name);
  await trigger.click();
  await expect(portfolio).toHaveText('Me');
  await upload('E2ECSV,3,110,400,329.99,,,,');
  await expect(dialog.getByRole('status')).toHaveText('1 holding ready to import.');
  await expect(preview).toContainText('Already held');
  const missing = dialog.getByRole('region', { name: 'Missing from CSV (2)' });
  const keep = missing
    .getByRole('group', { name: 'E2EKEEP' })
    .getByRole('button', { name: 'Keep' });
  const drop = missing.getByRole('group', { name: 'E2EDROP' });
  await expect(keep).toHaveAttribute('aria-pressed', 'true');
  await expect(drop.getByRole('button', { name: 'Keep' })).toHaveAttribute('aria-pressed', 'true');
  const missingPicks = missing.getByRole('group', { name: 'Missing holdings' });
  await missingPicks.getByRole('button', { name: 'Delete all' }).click();
  await expect(dialog.getByRole('button', { name: 'Import and delete (2)' })).toBeVisible();
  await missingPicks.getByRole('button', { name: 'Keep all' }).click();
  await expect(keep).toHaveAttribute('aria-pressed', 'true');
  await drop.getByRole('button', { name: 'Delete' }).click();
  await expect(drop.getByRole('button', { name: 'Delete' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-import-review', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Import and delete (1)' }).click();
  await expect(dialog).toBeHidden();
  await expect(toast('Imported 1 holding into Me. Deleted 1 holding.')).toBeInViewport({
    ratio: 1,
  });
  await screenshot(page, 'stock-import-result', testInfo.project.name);
  await expect(page.getByText('E2EKEEP', { exact: true })).toBeVisible();
  await expect(page.getByText('E2EDROP', { exact: true })).toBeHidden();
  await expect(page.getByText('E2ECSV', { exact: true })).toHaveCount(1);

  const openHolding = async (quantity: string, invested: string, avgPrice?: string) => {
    if (isMobile(testInfo)) await page.getByRole('button', { name: /^E2ECSV/ }).click();
    else await page.getByRole('button', { name: 'Edit E2ECSV' }).click();
    const editor = page.getByRole('dialog', { name: 'Edit stock' });
    await expect(editor.locator('#stock-portfolio')).toBeDisabled();
    await expect(editor.getByLabel('Quantity')).toHaveValue(quantity);
    await expect(editor.getByLabel(/^Invested/)).toHaveValue(invested);
    if (avgPrice) await expect(editor.getByLabel(/^Average price/)).toHaveValue(avgPrice);
    await editor.getByRole('button', { name: 'Cancel' }).click();
    await expect(editor).toBeHidden();
  };
  await openHolding('3', '329.99', '110');

  // A holding already saved can be left as it is, in a file of any length
  await actions.click();
  await trigger.click();
  const keepRow = 'E2EKEEP,9,40,,360,,,,';
  const long = Array.from({ length: 40 }, (_, i) => `E2EL${i},1,10,,10,,,,`);
  await upload([keepRow, ...long].join('\n'));
  const keepBox = dialog.getByRole('checkbox', { name: 'Import E2EKEEP' });
  if (!isMobile(testInfo)) {
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(keepBox).toBeInViewport({ ratio: 0.99 });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await expect(keepBox).toBeInViewport({ ratio: 0.99 });
  await keepBox.uncheck();
  await expect(dialog.getByRole('status')).toHaveText('40 holdings ready to import. 1 not ticked.');
  const quick = dialog.getByRole('group', { name: 'Rows to import' });
  await quick.getByRole('button', { name: 'Held (1)' }).click();
  await expect(dialog.getByRole('status')).toHaveText('1 holding ready to import. 40 not ticked.');
  await quick.getByRole('button', { name: 'New (40)' }).click();
  await expect(keepBox).not.toBeChecked();
  await animationsDone(page);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-import-long', testInfo.project.name);
  await upload(keepRow);
  await keepBox.uncheck();
  await submit.click();
  await expect(dialog.getByText('Tick at least one holding to import.')).toBeVisible();
  await upload(`${keepRow}\nE2ECSV,3,110,400,329.99,,,,`);
  await keepBox.uncheck();
  await submit.click();
  await expect(toast('Imported 1 holding into Me. Left out 1.')).toBeVisible();
  expect(
    await adminSelect('stock_holdings', { owner_id: `eq.${ownerId}`, symbol: 'eq.E2EKEEP' }),
  ).toMatchObject([{ quantity: 1, invested: 40 }]);

  // India and US are separate pages; the market toggle is gone.
  await expect(page.getByRole('group', { name: 'Market' })).toHaveCount(0);
  await page
    .getByRole('navigation')
    .getByRole('link', { name: /US Stocks/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/stocks\/us$/);
  await expect(page.getByRole('heading', { level: 1, name: 'US stocks' })).toBeVisible();
  await expect(trigger).toBeHidden();
  await expect(page.getByText('E2ECSV', { exact: true })).toBeVisible();
  await page.goto('/stocks/india');
  await choosePortfolio(page, 'Family');
  await openHolding('9', '99');
});

async function expectCardAlignment(card: Locator): Promise<void> {
  const value = await card.locator('.invested .app-num').boundingBox();
  const gainLoss = await card.locator('.return .app-num').boundingBox();
  const dailyFigures = card.locator('.day-change .app-num');
  const dailyChange = await dailyFigures.boundingBox();
  const priceBox = await card.locator('.latest-price').boundingBox();
  const price = card.locator('.latest-price');
  const priceOnOneLine = await price.evaluate((label) => {
    const range = document.createRange();
    range.selectNodeContents(label);
    const lines = Array.from(range.getClientRects(), (rect) => rect.top);
    return Math.max(...lines) - Math.min(...lines) < 4;
  });

  expect(priceOnOneLine).toBe(true);
  await expect(dailyFigures).toHaveCSS('white-space', 'nowrap');
  expect(dailyChange!.y).toBeGreaterThan(priceBox!.y + priceBox!.height);
  expect(Math.abs(gainLoss!.y - dailyChange!.y)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(value!.x + value!.width - (dailyChange!.x + dailyChange!.width)),
  ).toBeLessThanOrEqual(1);
}

test('stocks: US ledger transition, wallet and trade imports, and INR toggle', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  test.setTimeout(60_000);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await adminUpsert('stock_price_latest', [
    { market: 'IN', symbol: 'E2EIN', close: 150, price_date: daysAgo(0), prev_close: 140 },
    { market: 'US', symbol: 'E2EUS', close: 60, price_date: daysAgo(1), prev_close: 62 },
    { market: 'US', symbol: 'E2ENEW', close: 24, price_date: daysAgo(0), prev_close: 23 },
  ]);
  await adminUpsert('fx_latest', [{ pair: 'USDINR', rate: 85, rate_date: daysAgo(0) }]);
  await adminInsert('stock_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'IN',
      symbol: 'E2EIN',
      currency: 'INR',
      quantity: 10,
      invested: 1000,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'US',
      symbol: 'E2EUS',
      name: 'E2E Corp',
      currency: 'USD',
      quantity: 10,
      invested: 700,
      avg_price: 70,
    },
  ]);

  await useHoldingsSession(page);
  await page.goto('/stocks/india');
  const stat = (label: string) => statCard(page, label);

  // Indian stocks: 10 x 150
  await expect(stat('Current value')).toContainText('₹1,500');
  await expect(stat('1 Day Change')).toContainText('+₹100');
  await expectNoHorizontalScroll(page);
  const viewport = page.viewportSize()!;
  if (mobile) {
    const indiaCard = page
      .getByRole('list', { name: 'Indian stocks' })
      .getByRole('button', { name: /E2EIN/ });
    await expectCardAlignment(indiaCard);
    await indiaCard.screenshot({
      path: `test-results/screens/stock-card-india-${testInfo.project.name}.png`,
    });
  }

  // US tab in USD, then INR (rates may differ if another test changed USDINR, so the INR check
  // only looks for the rupee sign).
  await page.goto('/stocks/us');
  await expect(stat('Current value')).toContainText('$600.00');
  await expect(stat('Total P&L')).toContainText('-$100.00');
  const list = mobile
    ? page.getByRole('list', { name: 'US stocks' })
    : page.getByRole('table', { name: 'US stocks' });
  if (mobile) {
    // The symbol and value lead the row, with position and price details below.
    // (10 x $60, $700 invested, previous close $62)
    const card = list.locator('app-stock-card').filter({ hasText: 'E2EUS' });
    await expect(card).toContainText(/Qty\.\s10/);
    await expect(card).toContainText('-14.29%');
    await expect(card).toContainText('$600.00');
    await expect(card).toContainText('Invested $700.00');
    await expect(card.locator('.meta-right')).toContainText('Avg. $70.00');
    await expect(card.locator('.meta-right')).toHaveCSS('text-align', 'end');
    await expect(card.locator('.card-heading').getByText('Me', { exact: true })).toBeVisible();
    await expect(card).toContainText('LTP $60.00');
    await expect(card).toContainText(/1 Day Change\s+-\$20\.00\s*\(-3\.23%\)/);
    await expectCardAlignment(card);
    await page.setViewportSize({ ...viewport, width: 360 });
    await expectCardAlignment(card);
    await expectNoHorizontalScroll(page);
    await card.screenshot({
      path: `test-results/screens/stock-card-us-360-${testInfo.project.name}.png`,
    });
    await page.setViewportSize(viewport);
  } else {
    await expect(list.getByRole('columnheader', { name: 'Company', exact: true })).toHaveCount(0);
    await expect(list.getByRole('columnheader', { name: 'Portfolio', exact: true })).toBeVisible();
    await expect(list.getByRole('columnheader', { name: 'Invested' })).toBeVisible();
    await expect(list.getByRole('cell', { name: '$700.00', exact: true }).first()).toBeVisible();
    await expect(list.getByRole('columnheader', { name: 'Value (INR)' })).toBeVisible();
    await expect(list.getByRole('columnheader', { name: 'Quantity' })).toBeVisible();
    await expect(list.getByRole('cell', { name: '10', exact: true })).toBeVisible();
    await expect(list.getByRole('columnheader', { name: 'Latest price' })).toBeVisible();
    await expect(list.getByRole('cell', { name: /^\$60\.00/ })).toBeVisible();
  }
  await previewScreenshots(page, 'stocks-us', testInfo.project.name);
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  const actionsPanel = page.getByRole('dialog', { name: 'Holdings actions' });
  await expect(actionsPanel.getByRole('button')).toHaveText([
    'Sync from INDmoney',
    'Export CSV',
    ...(isMobile(testInfo) ? ['Show compact rows'] : []),
  ]);
  await page.keyboard.press('Escape');
  await expect(actionsPanel).toBeHidden();
  await reportFilters(page).select('Returns', 'Gainers');
  await expect(list).toContainText('No stocks match.');
  await reportFilters(page).select('Returns', 'All');
  await page
    .getByRole('group', { name: 'Show amounts in' })
    .getByRole('button', { name: 'INR' })
    .click();
  await expect(stat('Current value')).toContainText('₹');
  await expect(stat('Current value')).not.toContainText('$');
  await expect(page.getByText(/Invested cost is estimated/)).toBeVisible();
  if (mobile)
    await expectCardAlignment(list.locator('app-stock-card').filter({ hasText: 'E2EUS' }));
  await expectNoHorizontalScroll(page);

  await choosePortfolio(page, 'Me');
  const usViews = page.getByRole('tablist', { name: 'US stocks' });
  // The USD | INR switch sits on the tab row and stays put on every tab.
  const marketBarSpacing = () =>
    page.locator('.holdings-tabs').evaluate((card) => {
      const { x, y } = card.getBoundingClientRect();
      const box = card.querySelector('.list-tools .p-selectbutton')!.getBoundingClientRect();
      return [box.x - x, box.y - y, box.width, box.height];
    });
  await expect(usViews).toBeVisible();
  const holdingsSpacing = await marketBarSpacing();
  await usViews.getByRole('tab', { name: 'Wallet', exact: true }).click();
  await expect.poll(marketBarSpacing).toEqual(holdingsSpacing);
  await page.getByRole('button', { name: 'Ledger actions' }).click();
  await page.getByRole('button', { name: 'Start fresh with a US ledger' }).click();
  const start = page.getByRole('dialog', { name: 'Start fresh with a US ledger' });
  await start.getByRole('button', { name: 'Preview' }).click();
  await expect(start.getByText('1 US holding will be removed.')).toBeVisible();
  await start.getByRole('button', { name: 'Replace holdings' }).click();
  await expect(start).toBeHidden();

  const upload = async (label: string, csv: string) => {
    await page.getByRole('button', { name: 'Ledger actions' }).click();
    await page.getByRole('button', { name: label }).click();
    const editor = page.getByRole('dialog', { name: label });
    await editor.getByLabel('CSV file').setInputFiles({
      name: 'sample.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await expect(editor.getByText('sample.csv', { exact: true })).toBeVisible();
    if (label === 'Import dividend CSV') {
      // WebKit can report a fractional intersection for a fully visible amount.
      await expect(editor.getByText('$1.00', { exact: true })).toBeInViewport({ ratio: 0.999 });
    }

    await expect(
      editor
        .getByRole('list', { name: 'CSV entries preview' })
        .or(editor.getByRole('table', { name: 'CSV entries preview' })),
    ).toBeVisible();
    const fields = await editor.locator('.import-fields').evaluate((row) => {
      const portfolio = row.querySelector('.import-portfolio')!.getBoundingClientRect();
      const picker = row.querySelector('.import-file-picker')!.getBoundingClientRect();
      return {
        portfolioY: portfolio.y,
        pickerY: picker.y,
        portfolioHeight: portfolio.height,
        pickerHeight: picker.height,
      };
    });
    expect(fields.pickerHeight).toBeCloseTo(fields.portfolioHeight, 0);
    if (mobile) expect(fields.pickerY).toBeGreaterThan(fields.portfolioY);
    else expect(fields.pickerY).toBeCloseTo(fields.portfolioY, 0);
    await screenshot(
      page,
      `stock-import-us-${label.toLowerCase().replace('import ', '').replace(' csv', '')}`,
      testInfo.project.name,
    );
    await editor.getByRole('button', { name: 'Preview' }).click();
    const review = editor.locator('.review');
    await expect(review.getByText('Wallet cash after import')).toBeVisible();
    // Only trades change the shares held, and quantities have no trailing zeros
    const shares = review.locator('.review-shares');
    if (label === 'Import trades CSV') await expect(shares).toHaveText(/^\s*E2ENEW\s*0\.25\s*$/);
    else await expect(shares).toHaveCount(0);
    await review.scrollIntoViewIfNeeded();
    await screenshot(page, `stock-import-us-review-${label.split(' ')[1]}`, testInfo.project.name);
    await editor.getByRole('button', { name: 'Apply import' }).click();
    await expect(editor).toBeHidden();
  };
  await upload(
    'Import wallet CSV',
    'Transaction Date,Bank Used,Money Movement,INR Amount,GST Charged,TCS Charged(Indicative),Bank Fixed Fee,Exchange Rate,USD Amount,Broker\n' +
      '2026-12-01,,Deposit,4500,45,-,-,90,50,',
  );
  await expect(stat('Wallet balance')).toContainText('₹4,250');
  await upload(
    'Import dividend CSV',
    'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax\n' +
      'Sample Holdings,E2ENEW,2026-12-02,85,1.25,106.25,0.25,21.25',
  );
  const dividends = page
    .getByRole('table', { name: 'Dividend credits' })
    .or(page.getByRole('list', { name: 'Dividend credits' }));
  await expect(dividends.getByText('E2ENEW', { exact: true })).toBeVisible();
  const dividendEntry = dividends.getByRole(mobile ? 'listitem' : 'row').filter({
    has: page.getByRole('button', { name: /Edit dividend credit from/ }),
  });
  await expect(dividendEntry.getByText('$0.25', { exact: true })).toBeVisible();
  await expect(stat('Wallet balance')).toContainText('₹4,335');
  await dividends.getByRole('button', { name: /Edit dividend credit from/ }).click();
  const dividendEditor = page.getByRole('dialog', { name: 'Edit dividend credit' });
  const dividendRate = dividendEditor.getByLabel('Exchange Rate (INR per USD)');
  await expect(dividendRate).toHaveValue('85');
  await dividendRate.fill('0');
  await dividendEditor.getByRole('button', { name: 'Save' }).click();
  await expect(dividendEditor.getByText(/must be a positive number/)).toBeVisible();
  await dividendRate.fill('120');
  await dividendEditor.getByRole('button', { name: 'Save' }).click();
  await expect(dividendEditor).toBeHidden();
  await expect(dividends.getByText('120', { exact: true })).toBeVisible();
  await expect(stat('Wallet balance')).toContainText('₹4,335');

  // The same credit with other amounts, as another broker report gives it, is pointed out.
  await page.getByRole('button', { name: 'Ledger actions' }).click();
  await page.getByRole('button', { name: 'Import dividend CSV' }).click();
  const sameDate = page.getByRole('dialog', { name: 'Import dividend CSV' });
  await sameDate.getByLabel('CSV file').setInputFiles({
    name: 'same-date.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax\n' +
        'Sample Holdings,E2ENEW,2026-12-02,85,1.25,106.25,0.94,79.9\n' +
        'Sample Holdings,E2ENEW,2026-12-03,85,1.25,106.25,0.94,79.9',
    ),
  });
  await sameDate.getByRole('button', { name: 'Preview' }).click();
  const sameDateNote = sameDate.getByText(/1 dividend is for a stock and date already recorded/);
  await expect(sameDateNote).toBeVisible();
  await expect(sameDate.getByText('Same date saved', { exact: true })).toBeVisible();
  await screenshot(page, 'stock-import-us-dividend-same-date', testInfo.project.name);
  await sameDate
    .getByRole('checkbox', { name: /E2ENEW/ })
    .first()
    .uncheck();
  await expect(sameDateNote).toBeHidden();
  await cancelAndDiscard(sameDate);

  await usViews.getByRole('tab', { name: 'Trades', exact: true }).click();
  await expect.poll(marketBarSpacing).toEqual(holdingsSpacing);
  // The tab is kept in the address, so a reload (or a link) opens it again.
  await expect(page).toHaveURL(/[?&]view=trades/);
  await page.reload();
  await expect(usViews.getByRole('tab', { name: 'Trades', exact: true })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  // The currency choice is not kept across a reload.
  await page
    .getByRole('group', { name: 'Show amounts in' })
    .getByRole('button', { name: 'INR' })
    .click();
  await upload(
    'Import trades CSV',
    'Trade Date,Ticker,Side,Quantity,($) Price,($) Amount,($) Commission,Status,Broker\n' +
      '2026-12-02,E2ENEW,Buy,0.5,20,10,0.05,,\n' +
      '2026-12-03,E2ENEW,Sell,0.25,24,6,0.01,,',
  );
  await expect(
    page.getByRole('alert').filter({ hasText: 'Imported 2 entries into Me.' }),
  ).toBeVisible();
  // The same file again: saved rows are unticked and stay in place
  const reimport = async (label: string, csv: string, name: RegExp) => {
    await page.getByRole('button', { name: 'Ledger actions' }).click();
    await page.getByRole('button', { name: label }).click();
    const editor = page.getByRole('dialog', { name: label });
    await editor.getByLabel('CSV file').setInputFiles({
      name: 'duplicate.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv),
    });
    await editor.getByRole('button', { name: 'Preview' }).click();
    const again = editor.getByRole('checkbox', { name });
    await expect(again).not.toBeChecked();
    await expect(editor.getByText('Already saved')).toBeVisible();
    await expect(editor.getByText('Nothing new to import. 1 left out.')).toBeVisible();
    await editor.getByRole('button', { name: 'Apply import' }).click();
    await expect(editor.getByText('Tick at least one entry to import.')).toBeVisible();
    if (!mobile) {
      await page.setViewportSize({ width: 768, height: 1024 });
      await expect(again).toBeInViewport({ ratio: 0.99 });
      await animationsDone(page);
      const tablet = label.toLowerCase().replaceAll(' ', '-');
      await screenshot(page, `${tablet}-tablet`, testInfo.project.name);
      await page.setViewportSize({ width: 1440, height: 900 });
    }
    await expect(again).toBeInViewport({ ratio: 0.99 });
    if (!mobile) {
      // Every column fits on desktop, without scrolling sideways
      const area = editor.locator('.app-table-scroll-area');
      await expect
        .poll(() => area.evaluate((el) => el.scrollWidth - el.clientWidth))
        .toBeLessThanOrEqual(1);
    }
    await again.press('Space');
    await expect(again).toBeChecked();
    await editor.getByRole('button', { name: 'Preview' }).click();
    await expect(editor.getByText('1 entry will be imported.', { exact: true })).toBeVisible();
    await expect(editor.getByRole('button', { name: 'Apply import' })).toBeEnabled();
    await animationsDone(page);
    await expectNoHorizontalScroll(page);
    const shot = label.toLowerCase().replace('import ', '').replace(' csv', '');
    await screenshot(page, `stock-import-us-${shot}-again`, testInfo.project.name);
    await cancelAndDiscard(editor);
  };
  await reimport(
    'Import trades CSV',
    'Trade Date,Ticker,Side,Quantity,($) Price,($) Amount,($) Commission,Status,Broker\n' +
      '2026-12-02,E2ENEW,Buy,0.5,20,10,0.05,,',
    /E2ENEW/,
  );
  // File order is kept, and a new row can be left out before the saved row is counted
  await page.getByRole('button', { name: 'Ledger actions' }).click();
  await page.getByRole('button', { name: 'Import trades CSV' }).click();
  const mixed = page.getByRole('dialog', { name: 'Import trades CSV' });
  await mixed.getByLabel('CSV file').setInputFiles({
    name: 'mixed.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Trade Date,Ticker,Side,Quantity,($) Price,($) Amount,($) Commission,Status,Broker\n' +
        '2026-12-01,E2EMIXA,Buy,0.1,20,2,0,,\n' +
        '2026-12-02,E2ENEW,Buy,0.5,20,10,0.05,,\n' +
        '2026-12-03,E2EMIXB,Buy,0.1,30,3,0,,',
    ),
  });
  await mixed.getByRole('button', { name: 'Preview' }).click();
  await expect(mixed.getByText('2 entries will be imported. 1 left out.')).toBeVisible();
  const mixedBoxes = mixed.getByRole('checkbox');
  await expect(mixedBoxes.nth(0)).toHaveAccessibleName(/E2EMIXA/);
  await expect(mixedBoxes.nth(1)).toHaveAccessibleName(/E2ENEW/);
  await expect(mixedBoxes.nth(1)).not.toBeChecked();
  await expect(mixedBoxes.nth(2)).toHaveAccessibleName(/E2EMIXB/);
  // A quick select needs a new Preview, like a single tick
  const picks = mixed.getByRole('group', { name: 'Rows to import' });
  await picks.getByRole('button', { name: 'Select all' }).click();
  await expect(mixedBoxes.nth(1)).toBeChecked();
  await expect(mixed.getByRole('button', { name: 'Preview' })).toBeVisible();
  await picks.getByRole('button', { name: 'New (2)' }).click();
  await expect(mixedBoxes.nth(1)).not.toBeChecked();
  await mixedBoxes.nth(0).uncheck();
  await mixed.getByRole('button', { name: 'Preview' }).click();
  await expect(mixed.getByText('1 entry will be imported. 2 left out.')).toBeVisible();
  await expect(mixed.locator('.review-shares')).toContainText(/E2EMIXB\s*0\.1\s*E2ENEW\s*0\.25/);
  await expect(mixed.locator('.review-shares')).not.toContainText('E2EMIXA');
  await expect(mixedBoxes.nth(1)).not.toBeChecked();
  await animationsDone(page);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'stock-import-us-mixed', testInfo.project.name);
  await cancelAndDiscard(mixed);
  await usViews.getByRole('tab', { name: 'Wallet', exact: true }).click();
  await page
    .getByRole('group', { name: 'Wallet activity' })
    .getByRole('button', { name: 'Movements' })
    .click();
  await expect(stat('Wallet balance')).toContainText('₹3,990');
  await reimport(
    'Import wallet CSV',
    'Transaction Date,Bank Used,Money Movement,INR Amount,GST Charged,TCS Charged(Indicative),Bank Fixed Fee,Exchange Rate,USD Amount,Broker\n' +
      '2026-12-01,,Deposit,4500,45,-,-,90,50,',
    /Deposit/,
  );
  await reimport(
    'Import dividend CSV',
    'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax\n' +
      'Sample Holdings,E2ENEW,2026-12-02,85,1.25,106.25,0.25,21.25',
    /E2ENEW/,
  );
  await page
    .getByRole('group', { name: 'Wallet activity' })
    .getByRole('button', { name: 'Movements' })
    .click();
  await page.getByRole('button', { name: /^Edit wallet movement from 1 Dec 2026/ }).click();
  const movement = page.getByRole('dialog', { name: 'Edit wallet movement' });
  await expect(movement.getByLabel('GST Charged', { exact: true })).toHaveValue('45');
  await movement.getByLabel('GST Charged', { exact: true }).fill('40.25');
  await movement.getByRole('button', { name: 'Save' }).click();
  await expect(movement).toBeHidden();
  const wallet = page.getByRole('region', { name: 'US Wallet', exact: true });
  const walletEntry = wallet.getByRole(mobile ? 'listitem' : 'row').filter({
    has: page.getByRole('button', { name: /^Edit wallet movement from 1 Dec 2026/ }),
  });
  await expect(walletEntry.getByText('₹40.25', { exact: true })).toBeVisible();
  await screenshot(page, 'stocks-us-wallet-ledger', testInfo.project.name);

  await usViews.getByRole('tab', { name: 'Holdings', exact: true }).click();
  await expect.poll(marketBarSpacing).toEqual(holdingsSpacing);
  await expect(list).toContainText('E2ENEW');
  await expect(list).toContainText('0.25');
  // The remaining shares cost $5 principal and $0.025 in buy commission.
  await expect(stat('Invested')).toContainText('₹453');
  await expect(stat('Invested')).toContainText('Buy commission ₹2.26');
  await expect(list).toContainText('₹2.26');
  await expect(list).toContainText('₹1,820.82');
  await page
    .getByRole('group', { name: 'Show amounts in' })
    .getByRole('button', { name: 'USD' })
    .click();
  await expect(stat('Invested')).toContainText('$5.00');
  await expect(list).toContainText('$0.03');
  await expect(stat('Total P&L')).toContainText('+19.40%');
  await page
    .getByRole('group', { name: 'Show amounts in' })
    .getByRole('button', { name: 'INR' })
    .click();
  await expect(page.getByText(/Invested cost is estimated/)).toHaveCount(0);
  const openUsHolding = async () => {
    await list.getByRole('button', { name: mobile ? /^E2ENEW/ : 'Edit E2ENEW' }).click();
    return page.getByRole('dialog', { name: 'Edit holding · E2ENEW' });
  };
  const adjustment = await openUsHolding();
  await expect(adjustment.getByRole('combobox', { name: 'Effective date' })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  await expect(adjustment.getByRole('button', { name: 'Stock split' })).toHaveCount(0);
  await expect(adjustment.getByLabel('Total cost (USD)')).toHaveCount(0);
  await adjustment.getByLabel('Share count').fill('0.75');
  await adjustment.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(adjustment).toBeHidden();
  await expect(list).toContainText('0.75');
  await expect(stat('Invested')).toContainText('₹453');
  await expect(stat('Invested')).toContainText('Buy commission ₹2.26');

  await openUsHolding();
  await adjustment.getByRole('button', { name: /0.75 shares/ }).click();
  const shareCount = adjustment.getByLabel('Share count');
  await expect(shareCount).toHaveValue('0.75');
  await shareCount.fill('');
  await expect(shareCount).toHaveValue('');
  await shareCount.fill('0.8');
  await expect(shareCount).toHaveValue('0.8');
  await adjustment.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(adjustment).toBeHidden();
  await expect(list).toContainText('0.8');
  await expect(stat('Invested')).toContainText('Buy commission ₹2.26');

  await openUsHolding();
  await adjustment.getByRole('button', { name: /0.8 shares/ }).click();
  await adjustment.getByRole('button', { name: 'Delete', exact: true }).click();
  await adjustment
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete', exact: true })
    .click();
  await expect(adjustment).toBeHidden();
  await expect(list).toContainText('0.25');

  await expectNoHorizontalScroll(page);
  await choosePortfolio(page, 'All');
  if (!mobile) {
    await adminInsert(
      'stock_holdings',
      Array.from({ length: 15 }, (_, index) => ({
        owner_id: ownerId,
        portfolio_id: ids['Me'],
        market: 'IN',
        symbol: `E2ESCROLL${index}`,
        currency: 'INR',
        quantity: 1,
        invested: 100,
      })),
    );
    await page.goto('/stocks/india');
    const scrollArea = page.getByRole('region', { name: 'Indian stocks scroll area' });
    await expect(scrollArea.getByRole('row')).toHaveCount(18);
    const viewport = page.viewportSize()!;
    // Finish at the original size so the keyboard check starts after the table has resized.
    for (const height of [1080, viewport.height]) {
      await page.setViewportSize({ ...viewport, height });
      await expect
        .poll(async () => {
          const box = (await scrollArea.boundingBox())!;
          return height - box.y - box.height;
        })
        .toBeCloseTo(designPx(testInfo, 48) + 1, 0);
    }
    const tableHeader = scrollArea.getByRole('columnheader', { name: 'Symbol', exact: true });
    const headerTop = (await tableHeader.boundingBox())!.y;
    await scrollArea.focus();
    const pageOffset = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('PageDown');
    await expect.poll(() => scrollArea.evaluate((area) => area.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(pageOffset);
    expect(Math.abs((await tableHeader.boundingBox())!.y - headerTop)).toBeLessThanOrEqual(1);
  }
});

test('stocks: wallet totals and balances use recorded deposits and current FX', async ({
  page,
}, testInfo) => {
  test.setTimeout(60_000);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const { Me: portfolioId } = await seedPortfolios(ownerId, ['Me']);
  const position = { owner_id: ownerId, portfolio_id: portfolioId };
  const walletEntry = {
    ...position,
    inr_amount: null,
    exchange_rate: null,
    gst: null,
    symbol: null,
    gross_amount: null,
    tax_withheld: null,
  };
  await adminUpsert('fx_latest', [{ pair: 'USDINR', rate: 85, rate_date: daysAgo(0) }]);
  await adminInsert('foreign_wallet_movements', [
    {
      ...walletEntry,
      side: 'deposit',
      entry_date: daysAgo(4),
      inr_amount: 4500,
      amount: 50,
      exchange_rate: 90,
      gst: 40.25,
    },
    {
      ...walletEntry,
      side: 'withdrawal',
      entry_date: daysAgo(1),
      inr_amount: 95,
      amount: 1,
      exchange_rate: 95,
    },
    {
      ...walletEntry,
      side: 'dividend',
      entry_date: daysAgo(2),
      symbol: 'E2EWTOT',
      amount: 1,
      gross_amount: 1.25,
      tax_withheld: 0.25,
    },
  ]);
  await adminInsert('foreign_trades', [
    {
      ...position,
      entry_date: daysAgo(3),
      symbol: 'E2EWTOT',
      side: 'buy',
      sequence_no: 1,
      quantity: 5,
      price: 1,
      amount: 5,
      commission: 0.05,
    },
  ]);
  await adminInsert('foreign_holdings', [
    {
      ...position,
      market: 'US',
      currency: 'USD',
      symbol: 'E2EWTOT',
      quantity: 5,
      invested: 5.05,
      buy_commission: 0.05,
    },
  ]);
  await adminUpsert('stock_price_latest', [
    { market: 'US', symbol: 'E2EWTOT', close: 2, price_date: daysAgo(0) },
  ]);

  await useHoldingsSession(page);
  // An old /stocks?market=US link still lands on US stocks.
  await page.goto('/stocks?market=US');
  await expect(page).toHaveURL(/\/stocks\/us$/);
  const stat = (label: string) => statCard(page, label);
  await expect(stat('Current value')).toContainText('$10.00');
  await expect(stat('Invested')).toContainText('$5.00');
  await expect(stat('Total loaded')).toContainText('$50.00');
  await expect(stat('Wallet balance')).toContainText('$44.95');

  await page
    .getByRole('group', { name: 'Show amounts in' })
    .getByRole('button', { name: 'INR' })
    .click();
  await expect(stat('Total loaded')).toContainText('₹4,500');
  await expect(stat('Wallet balance')).toContainText('₹3,821');

  await page
    .getByRole('tablist', { name: 'US stocks' })
    .getByRole('tab', { name: 'Wallet' })
    .click();
  const totals = (label: string) =>
    isMobile(testInfo)
      ? page.getByRole('region', { name: label })
      : page.getByRole('row', { name: new RegExp(label) });
  await expect(totals('Net movements')).toContainText('₹4,405.00');
  await expect(totals('Net movements')).toContainText('₹40.25');
  await expect(totals('Net movements')).toContainText('$49.00');

  // Filter and sort the wallet: totals follow the rows shown.
  const wallet = page.getByRole('region', { name: 'US Wallet', exact: true });
  const entries = wallet.getByRole(isMobile(testInfo) ? 'listitem' : 'row').filter({
    has: page.getByRole('button', { name: /^Edit wallet movement from/ }),
  });
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText('Withdrawal');
  await reportFilters(page).select('Type', 'Deposit');
  await expect(entries).toHaveCount(1);
  await expect(entries).toContainText('Deposit');
  await expect(totals('Net movements')).toContainText('₹4,500.00');
  await expect(totals('Net movements')).toContainText('$50.00');
  await reportFilters(page).clear();
  await expect(entries).toHaveCount(2);
  await reportFilters(page).sort('USD Amount', 'Descending');
  await expect(entries.first()).toContainText('Deposit');

  await page
    .getByRole('group', { name: 'Wallet activity' })
    .getByRole('button', { name: 'Dividends' })
    .click();
  await expect(totals('Dividend totals')).toContainText('$1.25');
  await expect(totals('Dividend totals')).toContainText('$0.25');
  await expect(totals('Dividend totals')).toContainText('$1.00');
  await expectNoHorizontalScroll(page);

  // Trades: filter by side and stock.
  await page
    .getByRole('tablist', { name: 'US stocks' })
    .getByRole('tab', { name: 'Trades' })
    .click();
  const trades = page.getByRole('region', { name: 'US Trades', exact: true });
  await reportFilters(page).select('Side', 'Sell');
  await expect(trades.getByText('No entries match.')).toBeVisible();
  await reportFilters(page).select('Side', 'Buy');
  await reportFilters(page).selected('Stock', 'All stocks');
  await expect(trades.getByRole('button', { name: /^Edit trade from/ })).not.toHaveCount(0);
  await expect(trades).toContainText('E2EWTOT');
  await expectNoHorizontalScroll(page);
});

test('US stocks: add a dividend to the wallet by hand', async ({ page }, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const { Me: portfolioId } = await seedPortfolios(ownerId, ['Me']);
  await adminInsert('foreign_wallet_movements', [
    {
      owner_id: ownerId,
      portfolio_id: portfolioId,
      side: 'deposit',
      entry_date: daysAgo(4),
      inr_amount: 4500,
      amount: 50,
      exchange_rate: 90,
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/stocks/us?view=wallet');
  await expect(statCard(page, 'Wallet balance')).toContainText('$50.00');

  const menu = page.getByRole('button', { name: 'Ledger actions' });
  const add = page.getByRole('button', { name: 'Add dividend credit' });
  const dialog = page.getByRole('dialog', { name: 'Add dividend credit' });
  const fill = async (symbol: string, gross: string, tax: string, net: string) => {
    await dialog.getByLabel('Symbol').fill(symbol);
    await dialog.getByLabel('($) Gross Dividend').fill(gross);
    await dialog.getByLabel('($) Tax Withheld').fill(tax);
    await dialog.getByLabel('($) Net Dividend').fill(net);
  };

  // From Movements: the menu offers both kinds, and adding a dividend shows the Dividends list.
  await menu.click();
  await expect(page.getByRole('button', { name: 'Add wallet movement' })).toBeVisible();
  await animationsDone(page);
  await screenshot(page, 'us-wallet-menu', testInfo.project.name);
  await add.click();
  await fill('e2ewadd', '2', '0.5', 'abc');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByText('($) Net Dividend must be a non-negative number.')).toBeVisible();
  await dialog.getByLabel('($) Net Dividend').fill('1.5');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'us-wallet-add-dividend', testInfo.project.name);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page
      .getByRole('group', { name: 'Wallet activity' })
      .getByRole('button', { name: 'Dividends', pressed: true }),
  ).toBeVisible();
  const wallet = page.getByRole('region', { name: 'US Wallet', exact: true });
  const credits = wallet.getByRole('button', { name: /^Edit dividend credit from/ });
  await expect(credits).toHaveCount(1);
  await expect(wallet).toContainText('E2EWADD');
  await expect(statCard(page, 'Wallet balance')).toContainText('$51.50');

  // From Dividends, with a rate.
  await menu.click();
  await expect(page.getByRole('button', { name: 'Add wallet movement' })).toHaveCount(0);
  await add.click();
  await fill('E2EWADD', '1', '0', '1');
  await dialog.getByLabel('Exchange Rate (INR per USD)').fill('88');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(credits).toHaveCount(2);
  await expect(statCard(page, 'Wallet balance')).toContainText('$52.50');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'us-wallet-dividends', testInfo.project.name);

  const saved = await adminSelect('foreign_wallet_movements', {
    portfolio_id: `eq.${portfolioId}`,
    side: 'eq.dividend',
    order: 'amount.desc',
  });
  expect(saved).toMatchObject([
    { symbol: 'E2EWADD', gross_amount: 2, tax_withheld: 0.5, amount: 1.5, exchange_rate: null },
    { symbol: 'E2EWADD', gross_amount: 1, tax_withheld: 0, amount: 1, exchange_rate: 88 },
  ]);
});
