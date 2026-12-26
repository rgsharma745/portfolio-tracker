import { reportFilters } from './support/report-filters';
import type { Page } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  ensureUser,
  expectNoHorizontalScroll,
  choosePortfolio,
  isMobile,
  pickDate,
  previewScreenshots,
  screenshot,
  seedPortfolios,
  adminInsert,
  adminSelect,
  animationsDone,
  useHoldingsSession,
  statCard,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

const now = new Date();
/** Start year of the current financial year (April to March). */
const currentFy = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
const lastFy = currentFy - 1;
const fyLabel = (start: number) => `FY ${start}–${String((start + 1) % 100).padStart(2, '0')}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "1 Sep 2025" as a pattern: en-IN prints "Sept" in Chrome and "Sep" in WebKit. */
const datePattern = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}${m === 9 ? 't?' : ''} ${y}`;
};

const JUNE = `${lastFy}-06-15`;
const SEPTEMBER = `${lastFy}-09-01`;

/** A year's row in the per-year table (a card on mobile). */
const yearRow = (page: Page, mobile: boolean, fy: number) =>
  mobile
    ? page.getByTestId(`dividend-year-${fy}`)
    : page
        .getByRole('table', { name: 'Dividends by financial year' })
        .locator('tr', { hasText: fyLabel(fy) });
/** A stock's row in the By stock tab (for the year picked there). */
const stockRow = (page: Page, mobile: boolean, market: string, symbol: string) =>
  mobile
    ? page.getByTestId(`dividend-stock-${market}:${symbol}`)
    : page
        .getByRole('table', { name: /^Dividends by stock/ })
        .locator('tbody tr', { hasText: symbol });
/** An entry's edit button: the pencil on desktop, the whole card on mobile. */
const editButton = (page: Page, mobile: boolean, symbol: string, iso: string) =>
  mobile
    ? page.getByRole('button', { name: new RegExp(`^${symbol} .*${datePattern(iso)}`) })
    : page.getByRole('button', {
        name: new RegExp(`^Edit ${symbol} dividend ${datePattern(iso)}$`),
      });

test('Dividends: India and US per financial year, by stock, edit, delete and portfolio scope', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const filters = reportFilters(page);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']); // cascades: no dividends

  await useHoldingsSession(page);
  await page.goto('/dividends');
  await expect(page.getByRole('heading', { level: 1, name: 'Dividends' })).toBeVisible();

  // First dividend, from the empty state: an Indian stock last year
  await page.getByRole('button', { name: 'Add first dividend' }).click();
  const first = page.getByRole('dialog', { name: 'Add dividend' });
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(
    first.getByText('Enter the stock symbol or ticker used by the exchange.'),
  ).toBeVisible();
  await expect(first.getByText('Enter the amount.')).toBeVisible();
  const symbol = first.getByRole('combobox', { name: 'Symbol' });
  await animationsDone(page);
  await symbol.pressSequentially('ABCDEFGHIJKLMNOPQRSTU');
  await expect(symbol).toHaveValue('ABCDEFGHIJKLMNOPQRST');
  await symbol.fill('e2ediva');
  await pickDate(page, first.getByLabel('Date received', { exact: true }), JUNE);
  await expect(first.getByText(`Counts for ${fyLabel(lastFy)}.`)).toBeVisible();
  await first.getByLabel('Amount (₹)').fill('1,500');
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(first).toBeHidden();

  // A US dividend needs the dollar amount as well as the rupees credited
  await page.getByRole('button', { name: 'Dividend actions' }).click();
  await page.getByRole('button', { name: 'Add dividend' }).click();
  const us = page.getByRole('dialog', { name: 'Add dividend' });
  await us.getByRole('button', { name: 'US' }).click();
  await us.getByRole('combobox', { name: 'Symbol' }).fill('E2EDIVUS');
  await pickDate(page, us.getByLabel('Date received', { exact: true }), SEPTEMBER);
  await us.getByLabel('Amount (₹)').fill('1700');
  await us.getByRole('button', { name: 'Save' }).click();
  await expect(us.getByText('Enter the amount.')).toBeVisible();
  await us.getByLabel('Amount ($)').fill('20');
  await us.getByRole('button', { name: 'Save' }).click();
  await expect(us).toBeHidden();

  // This year, in the Wife portfolio (dated today)
  await page.getByRole('button', { name: 'Dividend actions' }).click();
  await page.getByRole('button', { name: 'Add dividend' }).click();
  const wife = page.getByRole('dialog', { name: 'Add dividend' });
  await wife.getByRole('combobox', { name: 'Me' }).click(); // named by its value
  await page.getByRole('option', { name: 'Wife' }).click();
  // Symbols already used come up as suggestions
  await animationsDone(page);
  await wife.getByRole('combobox', { name: 'Symbol' }).pressSequentially('e2edi');
  await page.getByRole('option', { name: 'E2EDIVA', exact: true }).click();
  await expect(wife.getByRole('combobox', { name: 'Symbol' })).toHaveValue('E2EDIVA');
  await wife.getByLabel('Amount (₹)').fill('500');
  await wife.getByRole('button', { name: 'Save' }).click();
  await expect(wife).toBeHidden();

  const currentYear = statCard(page, `Received in ${fyLabel(currentFy)}`);
  const previousYear = statCard(page, `Received in ${fyLabel(lastFy)}`);
  const allTime = statCard(page, 'All time');
  await expect(currentYear).toContainText('₹500');
  await expect(previousYear).toContainText('₹3,200');
  await expect(allTime).toContainText('₹3,700');
  await expect(page.locator('.holdings-summary .stat-note')).toHaveCount(0);
  const currentBox = (await currentYear.boundingBox())!;
  const previousBox = (await previousYear.boundingBox())!;
  const totalBox = (await allTime.boundingBox())!;
  expect(currentBox.y).toBe(previousBox.y);
  expect(currentBox.x).toBeLessThan(previousBox.x);
  if (mobile) {
    expect(totalBox.y + totalBox.height).toBeLessThanOrEqual(currentBox.y);
    expect(totalBox.width).toBeCloseTo(currentBox.width + previousBox.width);
  } else {
    expect(totalBox.y).toBe(currentBox.y);
    expect(totalBox.x).toBeLessThan(currentBox.x);
  }
  const tab = (name: string) => page.getByRole('tab', { name });
  await expect(tab('By year')).toHaveAttribute('aria-selected', 'true');
  const last = yearRow(page, mobile, lastFy);
  await expect(last).toContainText('₹1,500');
  await expect(last).toContainText('₹1,700');
  await expect(last).toContainText('$20.00');
  await expect(last).toContainText('₹3,200');
  await expect(yearRow(page, mobile, currentFy)).toContainText('₹500');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'dividends', testInfo.project.name);

  // By stock covers all years at first: both years of E2EDIVA added up
  await tab('By stock').click();
  await filters.selected('Financial year', 'All years');
  await expect(stockRow(page, mobile, 'IN', 'E2EDIVA')).toContainText('₹2,000');
  await expect(stockRow(page, mobile, 'US', 'E2EDIVUS')).toContainText('₹1,700');
  await expect(stockRow(page, mobile, 'US', 'E2EDIVUS')).toContainText('$20.00');
  await expectNoHorizontalScroll(page);

  await previewScreenshots(page, 'dividend-stocks', testInfo.project.name);
  const picker = page.getByRole('combobox', { name: 'Sort by' });
  if (mobile) {
    await filters.sort('Received', 'Ascending');
  } else {
    await expect(picker).toHaveCount(0);
    await page.getByRole('button', { name: 'Received', exact: true }).click();
  }
  const firstStock = mobile
    ? page.getByTestId(/^dividend-stock-/).first()
    : page
        .getByRole('table', { name: /^Dividends by stock/ })
        .locator('tbody tr')
        .first();
  await expect(firstStock).toContainText('E2EDIVUS');
  if (!mobile) {
    await page.getByRole('button', { name: 'Received', exact: true }).click();
    await expect(page.getByRole('columnheader', { name: 'Received', exact: true })).toHaveAttribute(
      'aria-sort',
      'descending',
    );
    await expect(firstStock).toContainText('E2EDIVA');
  }
  await filters.select('Market', 'India');
  await expect(stockRow(page, mobile, 'US', 'E2EDIVUS')).toBeHidden();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('₹2,000');
  await filters.select('Stock', 'E2EDIVA');
  await expect(stockRow(page, mobile, 'US', 'E2EDIVUS')).toBeHidden();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('₹2,000');
  await stockRow(page, mobile, 'IN', 'E2EDIVA').click();
  await expect(tab('Entries')).toHaveAttribute('aria-selected', 'true');
  await filters.selected('Market', 'India');
  await filters.selected('Stock', 'E2EDIVA');
  await expect(page.getByRole('button', { name: /^(Edit )?E2EDIVA/ })).toHaveCount(2);
  await expect(editButton(page, mobile, 'E2EDIVUS', SEPTEMBER)).toBeHidden();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('₹2,000');
  await expectNoHorizontalScroll(page);

  await previewScreenshots(page, 'dividend-entries', testInfo.project.name);
  await filters.select('Financial year', fyLabel(lastFy));
  await filters.selected('Financial year', fyLabel(lastFy));
  await expect(page.getByRole('button', { name: /^(Edit )?E2EDIVA/ })).toHaveCount(1);

  await filters.select('Market', 'US');
  await filters.selected('Stock', 'All stocks');
  await expect(editButton(page, mobile, 'E2EDIVA', JUNE)).toBeHidden();
  await expect(editButton(page, mobile, 'E2EDIVUS', SEPTEMBER)).toBeVisible();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('₹1,700');
  await filters.clear();
  await expect(filters.trigger).toHaveAccessibleName('Filter');
  await filters.selected('Market', 'All markets');
  await filters.selected('Financial year', 'All years');
  await filters.selected('Stock', 'All stocks');
  await expect(editButton(page, mobile, 'E2EDIVUS', SEPTEMBER)).toBeVisible();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('₹3,700');

  // Picking a year in By year opens that year by stock
  await tab('By year').click();
  if (mobile) await last.click();
  else await last.getByRole('button', { name: `${fyLabel(lastFy)} by stock` }).click();
  await expect(tab('By stock')).toHaveAttribute('aria-selected', 'true');
  await filters.selected('Financial year', fyLabel(lastFy));
  await expect(stockRow(page, mobile, 'IN', 'E2EDIVA')).toContainText('₹1,500');

  const india = stockRow(page, mobile, 'IN', 'E2EDIVA');
  if (mobile) await india.click();
  else await india.getByRole('button').press('Enter');
  await filters.selected('Stock', 'E2EDIVA');
  await filters.selected('Financial year', fyLabel(lastFy));
  await expect(page.getByRole('button', { name: /^(Edit )?E2EDIVA/ })).toHaveCount(1);
  await filters.select('Stock', 'All stocks');
  await expect(editButton(page, mobile, 'E2EDIVUS', SEPTEMBER)).toBeVisible();
  await expect(editButton(page, mobile, 'E2EDIVA', JUNE)).toBeVisible();
  await expect(page.getByRole('button', { name: /^(Edit )?E2EDIVA/ })).toHaveCount(1);
  await expectNoHorizontalScroll(page);

  // Edit the US dividend's rupees
  if (mobile) await editButton(page, mobile, 'E2EDIVUS', SEPTEMBER).click();
  else await page.getByRole('cell', { name: '$20.00', exact: true }).first().click();
  const edit = page.getByRole('dialog', { name: 'Edit dividend' });
  await expect(edit.locator('#dividend-portfolio')).toBeDisabled();
  await expect(edit.getByLabel('Amount ($)')).toHaveValue('20');
  await edit.getByLabel('Amount (₹)').fill('1800');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await tab('By year').click();
  await expect(last).toContainText('₹3,300');

  // Scoped to Me, the Wife dividend drops out of this year
  await choosePortfolio(page, 'Me');
  await expect(statCard(page, `Received in ${fyLabel(currentFy)}`)).toContainText('₹0');
  await expect(allTime).toContainText('₹3,300');
  await choosePortfolio(page, 'All');

  // Delete the Indian dividend from last year
  await tab('Entries').click();
  await editButton(page, mobile, 'E2EDIVA', JUNE).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(edit).toBeHidden();
  await tab('By year').click();
  await expect(last).toContainText('₹1,800');
  await expect(allTime).toContainText('₹2,300');

  // A long table scrolls inside its own box with the header row pinned (desktop: phones list cards)
  if (mobile) return;
  await adminInsert(
    'dividends',
    Array.from({ length: 60 }, (_, i) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'IN',
      symbol: `E2ELONG${i}`,
      paid_on: `${lastFy}-07-01`,
      amount_inr: 100 + i,
    })),
  );
  await page.reload();
  await tab('Entries').click();
  const table = page.getByRole('table', { name: /^Dividend entries/ });
  await expect(table.getByText('E2ELONG59', { exact: true })).toBeAttached();
  const box = page.locator('.p-datatable-table-container').filter({ has: table });
  await box.evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect.poll(() => box.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  const header = table.locator('thead th').first();
  await expect(header).toBeInViewport();
  const [boxTop, headerTop] = await Promise.all([
    box.evaluate((el) => el.getBoundingClientRect().top),
    header.evaluate((el) => el.getBoundingClientRect().top),
  ]);
  expect(Math.abs(headerTop - boxTop)).toBeLessThan(4);
  // Nothing in the body draws over the pinned header (the first column and buttons are layered too)
  const onTop = (el: Element) => {
    const r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.left + 8, r.top + r.height / 2));
  };
  expect(await header.evaluate(onTop)).toBe(true);
  expect(await table.locator('thead th').last().evaluate(onTop)).toBe(true);
});

test('Dividends: import the template and a Zerodha report, skipping saved rows', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const project = testInfo.project.name;
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  const saved = () => adminSelect('dividends', { owner_id: `eq.${ownerId}`, order: 'symbol' });
  const toast = (text: string) => page.getByRole('alert').filter({ hasText: text });
  const dialog = page.getByRole('dialog', { name: 'Import dividends' });
  const upload = (...lines: string[]) =>
    dialog.getByLabel('Dividends CSV').setInputFiles({
      name: 'dividends.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(lines.join('\n')),
    });
  const TEMPLATE = 'Market,Symbol,Date received,Amount (INR),Amount (USD)';
  const ZERODHA = 'Symbol,Ex-date,Qty,Dividend per share,Total dividend';
  const rows = [`IN,e2ediva,${JUNE},"1,500.50",`, `US,E2EDIVUS,${SEPTEMBER},1700,20`];

  await useHoldingsSession(page);
  await page.goto('/dividends');
  await choosePortfolio(page, 'All');
  await expect(page.getByRole('heading', { name: 'No dividends yet' })).toBeVisible();
  await screenshot(page, 'dividends-empty', project);
  await page.getByRole('button', { name: 'Import CSV' }).click();
  await expect(dialog).toBeVisible();
  await animationsDone(page);
  await screenshot(page, 'dividend-import', project);

  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download template' }).click();
  expect((await download).suggestedFilename()).toBe('dividends-template.csv');

  // Unknown columns: the message names the headers in the file
  await upload('Symbol;Name;Date of Credit;($) Net Dividend', 'E2EDIVA;Sample;2025-06-15;1');
  await expect(
    dialog.getByText('Headers found in this file: Symbol;Name;Date of Credit;($) Net Dividend.'),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'dividend-import-headers', testInfo.project.name);

  // A bad file is refused as a whole
  await upload(TEMPLATE, rows[0], 'IN,E2EDIVB,2026-02-30,10,');
  await expect(dialog.getByText('CSV row 3 needs Date received')).toBeVisible();
  await expect(dialog.getByText('Dividends in CSV')).toBeHidden();

  await upload(TEMPLATE, ...rows);
  await expect(dialog.getByRole('status')).toHaveText('2 dividends ready to import.');
  await dialog.getByRole('button', { name: 'Import 2 dividends' }).click();
  await expect(dialog.getByText('Choose a portfolio.')).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Portfolio' }).click();
  await page.getByRole('option', { name: 'Wife', exact: true }).click();
  await dialog.getByRole('button', { name: 'Import 2 dividends' }).click();
  await expect(toast('Imported 2 dividends into Wife.')).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(await saved()).toMatchObject([
    { portfolio_id: ids['Wife'], symbol: 'E2EDIVA', paid_on: JUNE, amount_inr: 1500.5 },
    { portfolio_id: ids['Wife'], symbol: 'E2EDIVUS', market: 'US', amount_usd: 20 },
  ]);
  await expect(yearRow(page, mobile, lastFy)).toContainText('$20.00');

  // The same file again: nothing is ticked until a row is chosen
  await choosePortfolio(page, 'Wife');
  const open = async () => {
    await page.getByRole('button', { name: 'Dividend actions' }).click();
    await page.getByRole('button', { name: 'Import CSV' }).click();
    await expect(dialog).toBeVisible();
  };
  await open();
  await upload(TEMPLATE, ...rows);
  await expect(dialog.getByRole('status')).toHaveText('0 dividends ready to import. 2 not ticked.');
  await dialog.getByRole('button', { name: 'Import dividends' }).click();
  await expect(dialog.getByText('Tick at least one dividend to import.')).toBeVisible();
  const again = dialog.getByRole('checkbox', { name: /^Import E2EDIVA ·/ });
  await expect(again).not.toBeChecked();
  // The choice is in view without scrolling the table sideways, from tablet width up
  if (!mobile) {
    await page.setViewportSize({ width: 768, height: 1024 });
    await expect(again).toBeInViewport({ ratio: 0.99 });
    await page.setViewportSize({ width: 1440, height: 900 });
  }
  await expect(again).toBeInViewport({ ratio: 0.99 });
  await again.check();
  await animationsDone(page);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'dividend-import-again', project);
  await dialog.getByRole('button', { name: 'Import 1 dividend' }).click();
  await expect(toast('Imported 1 dividend into Wife. Left out 1.')).toBeVisible();
  await expect(dialog).toBeHidden();
  expect(await saved()).toHaveLength(3);

  // Zerodha's report: a long file, with the ex-date warning
  await open();
  const report = Array.from({ length: 40 }, (_, i) => `E2EZ${i}X,${JUNE},10,1.255,12.55`);
  // The saved row stays where the file has it, third, and matches without its mark
  report.splice(2, 0, `E2EDIVA#,${JUNE},100,15.005,1500.50`);
  await upload(ZERODHA, ...report);
  const boxes = dialog.getByRole('checkbox');
  await expect(boxes).toHaveCount(41);
  await expect(boxes.nth(1)).toBeChecked();
  await expect(boxes.nth(2)).toHaveAccessibleName(/^Import E2EDIVA ·/);
  await expect(boxes.nth(2)).not.toBeChecked();
  const quick = dialog.getByRole('group', { name: 'Rows to import' });
  const ready = dialog.getByRole('status');
  await quick.getByRole('button', { name: 'Clear all' }).click();
  await expect(ready).toHaveText('0 dividends ready to import. 41 not ticked.');
  await quick.getByRole('button', { name: 'Saved (1)' }).click();
  await expect(boxes.nth(2)).toBeChecked();
  await expect(ready).toHaveText('1 dividend ready to import. 40 not ticked.');
  await quick.getByRole('button', { name: 'Select all' }).click();
  await expect(ready).toHaveText('41 dividends ready to import.');
  await quick.getByRole('button', { name: 'New (40)' }).click();
  await expect(boxes.nth(2)).not.toBeChecked();
  await expect(dialog.getByText("Zerodha's ex-dates are used")).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveText(
    '40 dividends ready to import. 1 not ticked.',
  );
  await animationsDone(page);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'dividend-import-review', project);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/app-dark/);
  await screenshot(page, 'dividend-import-review-dark', project);
  await page.emulateMedia({ colorScheme: 'light' });
  await dialog.getByRole('button', { name: 'Import 40 dividends' }).click();
  await expect(dialog).toBeHidden();
  expect(await saved()).toHaveLength(43);
  // 1,500.50 twice, 1,700, and 40 of 12.55
  await expect(statCard(page, 'All time')).toContainText('₹5,203');
  for (const name of ['By year', 'By stock', 'Entries']) {
    await page.getByRole('tab', { name }).click();
    await expect(page.getByRole('button', { name: 'Dividend actions' })).toBeVisible();
    await animationsDone(page);
    await screenshot(page, `dividends-long-${name.toLowerCase().replace(' ', '-')}`, project);
  }
});

test('Dividends: import an INDmoney report with after-tax amounts', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  const project = testInfo.project.name;
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedPortfolios(ownerId, ['Me']);
  const dialog = page.getByRole('dialog', { name: 'Import dividends' });
  const report = [
    'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax',
    `"Sample Networks, Inc.",E2EIND,${JUNE},83.05,0.02,1.66,0,0`,
    `"Sample Networks, Inc.",E2EIND,${SEPTEMBER},85.5,1200.5,102642.75,900.38,76982.49`,
    `Sample Tiny,E2ETINY,${SEPTEMBER},85.5,0,0,0,0`,
    ...Array.from(
      { length: 30 },
      (_, i) => `Sample ${i},E2EI${i},${JUNE},83.05,10,830.5,7.5,622.88`,
    ),
  ];
  await useHoldingsSession(page);
  await page.goto('/dividends');
  await page.getByRole('button', { name: 'Import CSV' }).click();
  await dialog.getByLabel('Dividends CSV').setInputFiles({
    name: 'indmoney.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(report.join('\n')),
  });
  await expect(dialog.getByRole('status')).toHaveText('32 dividends ready to import.');
  await expect(dialog.getByText('1 row with a zero amount is left out.')).toBeVisible();
  await expect(dialog.getByText('₹76,982.49')).toBeVisible();
  // Every column of the table fits, up to the last one
  if (!mobile) {
    const status = dialog.getByText('New', { exact: true }).first();
    await expect(status).toBeInViewport({ ratio: 0.99 });
  }
  await animationsDone(page);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'dividend-import-indmoney', project);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveClass(/app-dark/);
  await screenshot(page, 'dividend-import-indmoney-dark', project);
  await page.emulateMedia({ colorScheme: 'light' });
  await dialog.getByRole('button', { name: 'Import 32 dividends' }).click();
  await expect(dialog).toBeHidden();
  expect(
    await adminSelect('dividends', {
      owner_id: `eq.${ownerId}`,
      symbol: 'eq.E2EIND',
      order: 'paid_on',
    }),
  ).toMatchObject([
    {
      market: 'US',
      amount_usd: 0.02,
      amount_inr: 1.66,
      exchange_rate: 83.05,
      amount_inr_after_tax: 0,
    },
    { paid_on: SEPTEMBER, amount_usd_after_tax: 900.38, amount_inr_after_tax: 76982.49 },
  ]);

  await page.getByRole('tab', { name: 'Entries' }).click();
  await expect(
    page.getByText(mobile ? '₹76,982 after tax' : '₹76,982', { exact: true }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);
  await previewScreenshots(page, 'dividend-entries-after-tax', project);

  // The details can be corrected by hand
  await editButton(page, mobile, 'E2EIND', SEPTEMBER).click();
  const edit = page.getByRole('dialog', { name: 'Edit dividend' });
  await expect(edit.getByLabel('Exchange rate')).toHaveValue('85.5');
  await expect(edit.getByLabel('After US tax ($')).toHaveValue('900.38');
  await animationsDone(page);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'dividend-edit-after-tax', project);
  await edit.getByLabel('After US tax (₹').fill('76000');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(
    page.getByText(mobile ? '₹76,000 after tax' : '₹76,000', { exact: true }),
  ).toBeVisible();
});

test('single-line report rows match Stocks and Mutual Funds', async ({ page }, testInfo) => {
  test.skip(isMobile(testInfo), 'Phones use cards');
  const owner_id = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(owner_id, ['Me', 'Family']);
  const holding = { owner_id, portfolio_id: ids['Me'] };
  const stock = { ...holding, market: 'IN', symbol: 'SAMPLE' };
  await adminInsert('stock_holdings', [{ ...stock, currency: 'INR', quantity: 1, invested: 100 }]);
  await adminInsert('mf_holdings', [
    { ...holding, scheme_name: 'Sample Fund', units: 1, invested: 100 },
  ]);
  await adminInsert('dividends', [{ ...stock, paid_on: JUNE, amount_inr: 100 }]);
  await adminInsert('pf_entries', [
    {
      ...holding,
      company: 'Sample Co',
      contribution_type: 'monthly',
      wage_year: lastFy,
      wage_month: 'May',
      transaction_date: JUNE,
      employee_amount: 100,
      employer_amount: 50,
      pension_amount: 50,
    },
  ]);
  await adminInsert('ppf_entries', [
    { ...holding, account: 'Sample PPF', entry_type: 'investment', entry_date: JUNE, amount: 500 },
  ]);
  await useHoldingsSession(page);
  const measure = async (name: string) => {
    const cell = page.locator('tbody tr:visible td:first-child').filter({ hasText: name }).first();
    await expect(cell).toBeVisible();
    await animationsDone(page);
    const misaligned = await cell.evaluate((el) => {
      const table = el.closest('table')!;
      return [...table.querySelectorAll('th, td, .sort-button, .detail-link, td.num .cell-sub')]
        .filter((node) => {
          const style = getComputedStyle(node);
          const numeric = !!node.closest('.num');
          if (node.matches('.sort-button'))
            return style.flexDirection !== (numeric ? 'row-reverse' : 'row');
          if (node.matches('.cell-sub'))
            return !['end', 'flex-end', 'flow-end'].includes(style.justifyContent);
          if (node.matches('td:not(.num)') && node.querySelector('.app-num')) return true;
          const allowed = numeric ? ['end', 'right'] : ['start', 'left'];
          return !allowed.includes(style.textAlign);
        })
        .map((node) => node.className || node.tagName);
    });
    expect.soft(misaligned, name).toEqual([]);
    return cell.evaluate((el) => {
      const { height, x } = el.getBoundingClientRect();
      // Layout snaps to 1/64px, so equal rows can differ by that much at the desktop density.
      const round = (value: number) => Math.round(value * 10) / 10;
      return { height: round(height), x: round(x) };
    });
  };
  await page.goto('/stocks/india');
  const reference = await measure('SAMPLE');
  await page.goto('/mutual-funds');
  expect(await measure('Sample Fund')).toEqual(reference);
  for (const [path, name] of [
    ['/pf', 'Sample Co'],
    ['/ppf', 'Sample PPF'],
  ]) {
    await page.goto(path);
    expect
      .soft(await measure(path === '/pf' ? name : fyLabel(lastFy)), path + ' summary')
      .toEqual(reference);
    await page.getByRole('tab', { name: 'Passbook' }).click();
    expect.soft(await measure(name), path + ' passbook').toEqual(reference);
  }
  await page.goto('/dividends');
  expect.soft(await measure(fyLabel(lastFy)), 'Dividend year').toEqual(reference);
  for (const name of ['By stock', 'Entries']) {
    await page.getByRole('tab', { name }).click();
    expect(await measure('SAMPLE')).toEqual(reference);
    await expect(page.getByRole('combobox', { name: 'Sort by' })).toHaveCount(0);
    await expect(page.getByRole('columnheader', { name: 'Market' })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'India', exact: true })).toBeVisible();
    const dateHeader = page.getByRole('columnheader', { name: /^(Last|Date) received/ });
    expect(await dateHeader.evaluate((el) => el.getBoundingClientRect().width)).toBeLessThan(210);
  }
});

test('Stock filter lists a shared symbol once and the row opens only its market', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const filters = reportFilters(page);
  const owner_id = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(owner_id, ['Me']);
  const base = { owner_id, portfolio_id: ids['Me'], symbol: 'SAMPLE' };
  await adminInsert('dividends', [
    { ...base, market: 'IN', paid_on: JUNE, amount_inr: 100 },
    { ...base, market: 'US', paid_on: SEPTEMBER, amount_inr: 170, amount_usd: 2 },
    { ...base, market: 'IN', symbol: 'OTHER', paid_on: JUNE, amount_inr: 10 },
  ]);
  await useHoldingsSession(page);
  await page.goto('/dividends');
  await page.getByRole('tab', { name: 'By stock' }).click();
  await filters.select('Stock', 'SAMPLE');
  await filters.selected('Stock', 'SAMPLE');
  await expect(stockRow(page, mobile, 'IN', 'OTHER')).toBeHidden();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('₹270');
  await page.getByRole('tab', { name: 'Entries' }).click();
  await expect(editButton(page, mobile, 'SAMPLE', JUNE)).toBeVisible();
  await expect(editButton(page, mobile, 'SAMPLE', SEPTEMBER)).toBeVisible();
  await page.getByRole('tab', { name: 'By stock' }).click();
  if (mobile) await stockRow(page, true, 'US', 'SAMPLE').click();
  else await page.getByRole('button', { name: 'SAMPLE US dividend entries' }).click();
  await filters.selected('Stock', 'SAMPLE');
  await filters.selected('Market', 'US');
  await expect(editButton(page, mobile, 'SAMPLE', JUNE)).toBeHidden();
  await expect(editButton(page, mobile, 'SAMPLE', SEPTEMBER)).toBeVisible();
});

test('Dividend filters offer search above five options and reset on close', async ({
  page,
}, testInfo) => {
  const filters = reportFilters(page);
  const owner_id = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(owner_id, ['Me']);
  await adminInsert(
    'dividends',
    ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA', 'ECHO'].map((symbol) => ({
      owner_id,
      portfolio_id: ids['Me'],
      symbol,
      paid_on: JUNE,
      amount_inr: 100,
      ...(symbol === 'ECHO' ? { market: 'US', amount_usd: 1 } : { market: 'IN' }),
    })),
  );
  await useHoldingsSession(page);
  await page.goto('/dividends');
  await page.getByRole('tab', { name: 'By stock' }).click();
  const search = page.getByRole('searchbox', { name: 'Search Stock options' });
  await filters.open('Stock');
  await expectNoHorizontalScroll(page);
  await search.fill('missing');
  await expect(page.getByText('No matching options')).toBeVisible();
  await search.fill('rAv');
  await expect(filters.options).toHaveCount(1);
  await filters.options.click();
  await filters.apply();
  await filters.selected('Stock', 'BRAVO');
  await filters.open('Stock');
  await expect(search).toHaveValue('');
  await filters.options.first().click();
  await filters.apply();
  await filters.select('Market', 'India');
  await filters.open('Stock');
  await expect(search).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(filters.trigger).toBeFocused();
});
