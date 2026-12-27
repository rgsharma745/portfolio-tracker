import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminDelete,
  adminInsert,
  adminSelect,
  adminUpsert,
  animationsDone,
  choosePortfolio,
  ensureUser,
  expectNoHorizontalScroll,
  isMobile,
  previewScreenshots,
  seedPortfolios,
  statCard,
  useHoldingsSession,
} from './support/fixtures';
import { reportFilters } from './support/report-filters';
import { FA_YEAR, seedScheduleFa } from './support/schedule-fa';

test.use({ storageState: { cookies: [], origins: [] } });

const holding = (page: Page, mobile: boolean, symbol: string) =>
  mobile
    ? page.getByRole('button', { name: new RegExp(`^${symbol} `) })
    : page
        .getByRole('table', { name: `Schedule FA ${FA_YEAR}` })
        .locator('tbody tr', { hasText: symbol });

async function csvFrom(page: Page, click: () => Promise<void>, year = FA_YEAR) {
  const [file] = await Promise.all([page.waitForEvent('download'), click()]);
  expect(file.suggestedFilename()).toBe(`schedule-fa-${year}-me.csv`);
  return (await readFile(await file.path(), 'utf8')).trimEnd().split('\r\n');
}

async function chooseAction(page: Page, name: string) {
  await page.getByRole('button', { name: 'Schedule FA actions' }).click();
  await page.getByRole('button', { name }).click();
}

test('Schedule FA: values, missing prices, company details and the CSV', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedScheduleFa(ownerId);
  let started = 0;
  await page.route('**/api/jobs/fetch_fa_data', (route) => {
    started++;
    return route.fulfill({ status: 202, json: { status: 'triggered' } });
  });

  await useHoldingsSession(page);
  await page.goto('/schedule-fa');
  await expect(page.getByRole('heading', { level: 1, name: 'Schedule FA' })).toBeVisible();
  // Two portfolios in scope: a return is for one person
  await page.locator('main').getByRole('button', { name: 'Me', exact: true }).click();

  // 10 bought at $100, 4 sold in June: peak on 3 March, 6 left at $130
  const stock = holding(page, mobile, 'E2EFAX');
  await expect(stock).toContainText('₹80,000');
  await expect(stock).toContainText('₹1,20,000');
  await expect(stock).toContainText(`3 Mar ${FA_YEAR}`);
  await expect(stock).toContainText('₹62,400');
  await expect(stock).toContainText('₹40,000');
  await expect(stock).toContainText(`2 Jun ${FA_YEAR}`);
  // 10 vested, 3 withheld for tax, FMV $110
  await expect(holding(page, mobile, 'E2EFAR')).toContainText('₹61,600');
  await expect(holding(page, mobile, 'E2EFANONE')).toContainText('Incomplete');
  await expect(statCard(page, 'Sale proceeds')).toContainText('₹40,000');
  await expectNoHorizontalScroll(page);
  await previewScreenshots(page, 'schedule-fa', testInfo.project.name);

  // What is missing, and a way to fetch it
  await page.getByRole('tab', { name: /^To check/ }).click();
  await expect(page.getByText(`No ${FA_YEAR} prices for E2EFANONE.`)).toBeVisible();
  await page.getByRole('button', { name: 'Fetch', exact: true }).click();
  await expect(page.getByText('Started. The result shows here')).toBeVisible();
  expect(started).toBe(1);
  await expectNoHorizontalScroll(page);
  await previewScreenshots(page, 'schedule-fa-issues', testInfo.project.name);

  // The unpriced stock has no name either: add it from the list
  await page.getByRole('button', { name: 'Add details' }).click();
  const details = page.getByRole('dialog', { name: 'Company details · E2EFANONE' });
  await expect(details.getByLabel('Address')).toHaveAttribute('placeholder', 'USA');
  await details.getByLabel('Name of entity').fill('E2E Unpriced Corp');
  await details.getByLabel('Address').fill('1 Sample Street, Sampleton');
  await details.getByLabel('Nature of entity').fill('Company');
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details).toBeHidden();
  await expect(page.getByRole('button', { name: 'Add details' })).toHaveCount(0);

  // Employer details go to the RSU company, whose name is not edited here
  await page.getByRole('tab', { name: 'Holdings' }).click();
  await holding(page, mobile, 'E2EFAR').click();
  const employer = page.getByRole('dialog', { name: 'Company details · E2EFAR' });
  await expect(employer.getByLabel('Name of entity')).toHaveCount(0);
  await employer.getByLabel('ZIP code').fill('01234');
  await employer.getByRole('button', { name: 'Save' }).click();
  await expect(employer).toBeHidden();
  const [saved] = await adminSelect('equity_securities', { owner_id: `eq.${ownerId}` });
  expect(saved).toMatchObject({ name: 'E2E Employer', zip_code: '01234', address: null });

  // Blank cells need a yes
  await chooseAction(page, 'Download CSV');
  const confirm = page.getByRole('dialog', { name: 'Download an incomplete file?' });
  const partial = await csvFrom(page, () =>
    confirm.getByRole('button', { name: 'Download' }).click(),
  );
  expect(partial).toHaveLength(4);
  expect(partial.find((line) => line.includes('Unpriced'))).toBe(
    `United States of America,2,E2E Unpriced Corp,"1 Sample Street, Sampleton",99999,Company,${FA_YEAR}-06-02,8000,,,0,0`,
  );

  // With every value known the file downloads at once
  await adminDelete('foreign_trades', {
    owner_id: `eq.${ownerId}`,
    symbol: 'eq.E2EFANONE',
  });
  await page.reload();
  await expect(holding(page, mobile, 'E2EFAX')).toBeVisible();
  await expect(holding(page, mobile, 'E2EFANONE')).toHaveCount(0);
  const lines = await csvFrom(page, () => chooseAction(page, 'Download CSV'));
  expect(lines).toEqual([
    'Country/Region name,Country Name and Code,Name of entity,Address of entity,ZIP Code,Nature of entity,Date of acquiring the interest,Initial value of the investment,Peak value of investment during the Period,Closing balance,Total gross amount paid/credited with respect to the holding during the period,Total gross proceeds from sale or redemption of investment during the period',
    `United States of America,2,E2E Employer,USA,01234,Company,${FA_YEAR}-02-03,61600,84000,72800,0,0`,
    `United States of America,2,E2E Sample 100 ETF,USA,99999,ETF,${FA_YEAR - 1}-02-03,80000,120000,62400,0,40000`,
  ]);

  if (!mobile) {
    const total = page.getByRole('table', { name: `Schedule FA ${FA_YEAR}` }).locator('tfoot tr');
    // Peaks of 84,000 and 1,20,000
    await expect(total).toContainText('₹2,04,000');
  }

  // Only RSU: the list and totals follow the filter, the file keeps every holding
  const filters = reportFilters(page);
  await filters.tick('Type', 'RSU');
  await filters.apply();
  await expect(holding(page, mobile, 'E2EFAX')).toHaveCount(0);
  await expect(holding(page, mobile, 'E2EFAR')).toBeVisible();
  await expect(statCard(page, 'Sale proceeds')).toContainText('₹0');
  await expectNoHorizontalScroll(page);
  await previewScreenshots(page, 'schedule-fa-filtered', testInfo.project.name);
  expect(await csvFrom(page, () => chooseAction(page, 'Download CSV (all types)'))).toEqual(lines);
  // Stocks as well as RSU: both are ticked, and every type together is no filter
  await filters.tick('Type', 'Stocks');
  await expect(filters.sheet.getByRole('checkbox', { name: 'RSU' })).toBeChecked();
  await expect(filters.sheet.getByRole('button', { name: /^Remove Type filter/ })).toHaveCount(2);
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/schedule-fa-type-filter-${testInfo.project.name}.png`,
  });
  await filters.apply();
  await expect(holding(page, mobile, 'E2EFAX')).toBeVisible();
  await expect(holding(page, mobile, 'E2EFAR')).toBeVisible();
  await expect(filters.trigger).toHaveAccessibleName('Filter');

  // The running year: values up to today, a blank closing balance and no question asked
  await page.getByRole('button', { name: 'Next year' }).click();
  await expect(page.getByText('The year is still running.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Next year' })).toBeDisabled();
  await expect(page.getByText('Incomplete')).toHaveCount(0);
  await expectNoHorizontalScroll(page);
  await previewScreenshots(page, 'schedule-fa-running', testInfo.project.name);
  const running = await csvFrom(page, () => chooseAction(page, 'Download CSV'), FA_YEAR + 1);
  // 7 shares and 6 shares at $140; cost is that of the shares held when the year began
  expect(running.slice(1)).toEqual([
    `United States of America,2,E2E Employer,USA,01234,Company,${FA_YEAR}-02-03,61600,78400,,0,0`,
    `United States of America,2,E2E Sample 100 ETF,USA,99999,ETF,${FA_YEAR - 1}-02-03,48000,67200,,0,0`,
  ]);
  await page.getByRole('button', { name: 'Previous year' }).click();
  await expect(page.getByText('The year is still running.')).toHaveCount(0);

  // The year before: only the first purchase, and no prices stored for it
  await page.getByRole('button', { name: 'Previous year' }).click();
  await expect(page.getByRole('heading', { name: String(FA_YEAR - 1), exact: true })).toBeVisible();
  await expect(statCard(page, `Closing balance, 31 Dec ${FA_YEAR - 1}`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Previous year' })).toBeDisabled();

  await choosePortfolio(page, 'Wife');
  await expect(page.getByText('Nothing to report yet')).toBeVisible();
});

test('Schedule FA: default company details can be accepted', async ({ page }, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedScheduleFa(ownerId);
  await useHoldingsSession(page);
  await page.goto('/schedule-fa');
  await page.locator('main').getByRole('button', { name: 'Me', exact: true }).click();

  // One company: fill in the defaults, change one, save
  await holding(page, isMobile(testInfo), 'E2EFAX').click();
  const details = page.getByRole('dialog', { name: 'Company details · E2EFAX' });
  const fill = details.getByRole('button', { name: 'Use defaults' });
  await expect(fill).toBeEnabled();
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/schedule-fa-details-${testInfo.project.name}.png`,
  });
  await fill.click();
  await expect(fill).toBeDisabled();
  await expect(details.getByLabel('Name of entity')).toHaveValue('E2E Sample 100 ETF');
  await expect(details.getByLabel('Address')).toHaveValue('USA');
  await details.getByLabel('ZIP code').fill('01234');
  await details.getByRole('button', { name: 'Save' }).click();
  await expect(details).toBeHidden();

  // The rest at once
  await page.getByRole('tab', { name: /^To check/ }).click();
  const review = page.getByText('is a default for');
  await expect(review).toContainText('E2EFANONE, E2EFAR');
  await expect(page.getByText('Company details saved')).toBeHidden();
  await previewScreenshots(page, 'schedule-fa-defaults', testInfo.project.name);
  await page.getByRole('button', { name: 'Accept defaults' }).click();
  await expect(page.getByText('Default company details accepted')).toBeVisible();
  await expect(review).toHaveCount(0);

  const defaults = { country_name: 'United States of America', country_code: '2', address: 'USA' };
  const companies = await adminSelect('foreign_companies', { owner_id: `eq.${ownerId}` });
  expect(companies.find((row) => row['symbol'] === 'E2EFAX')).toMatchObject({
    ...defaults,
    zip_code: '01234',
  });
  expect(companies.find((row) => row['symbol'] === 'E2EFANONE')).toMatchObject({
    ...defaults,
    zip_code: '99999',
    name: null,
  });
  const [employer] = await adminSelect('equity_securities', { owner_id: `eq.${ownerId}` });
  expect(employer).toMatchObject({ ...defaults, zip_code: '99999', name: 'E2E Employer' });
});

test('Schedule FA: a long list keeps its tabs and toolbar', async ({ page }, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedScheduleFa(ownerId);
  await adminInsert(
    'foreign_trades',
    Array.from({ length: 40 }, (_, i) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      side: 'buy',
      symbol: 'E2EFAX',
      entry_date: `${FA_YEAR}-07-${String((i % 28) + 1).padStart(2, '0')}`,
      quantity: i + 1,
      price: 100,
      amount: (i + 1) * 100,
      commission: 0,
      sequence_no: 10 + i,
    })),
  );
  await adminUpsert('settings', [
    { owner_id: ownerId, key: 'portfolio_scope', value: { portfolioId: ids['Me'] } },
  ]);
  await useHoldingsSession(page);
  await page.goto('/schedule-fa');
  await expect(holding(page, isMobile(testInfo), 'E2EFAR')).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Holdings' })).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Next year' })).toBeVisible();
  await expectNoHorizontalScroll(page);
  await previewScreenshots(page, 'schedule-fa-long', testInfo.project.name);
});

test('Schedule FA: prices fetched before the year ended leave the closing balance blank', async ({
  page,
}) => {
  const ids = await seedScheduleFa(await ensureUser(HOLDINGS_EMAIL));
  expect(ids['Me']).toBeTruthy();
  // Answered here: the stored rows are shared with other tests.
  await page.route('**/rest/v1/fa_prices*', async (route) => {
    const response = await route.fetch();
    const rows = (await response.json()) as Record<string, unknown>[];
    expect(rows.every((row) => 'updated_at' in row)).toBe(true);
    await route.fulfill({
      response,
      json: rows.map((row) => ({ ...row, updated_at: `${FA_YEAR}-12-20T00:00:00Z` })),
    });
  });
  await useHoldingsSession(page);
  await page.goto('/schedule-fa');
  await page.locator('main').getByRole('button', { name: 'Me', exact: true }).click();
  await page.getByRole('tab', { name: /^To check/ }).click();
  await expect(page.getByText(`E2EFAX: prices were fetched before ${FA_YEAR} ended`)).toBeVisible();
});

test('Schedule FA: dividends come from the Dividends page, not the US wallet', async ({
  page,
}, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedScheduleFa(ownerId);
  await adminInsert('dividends', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'US',
      symbol: 'E2EFAX',
      paid_on: `${FA_YEAR}-12-26`,
      amount_inr: 200,
      amount_usd: 2.5,
    },
  ]);
  await adminInsert('foreign_wallet_movements', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      side: 'dividend',
      symbol: 'E2EFAX',
      entry_date: `${FA_YEAR}-09-26`,
      currency: 'USD',
      amount: 7.5,
      gross_amount: 10,
      tax_withheld: 2.5,
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/schedule-fa');
  await page.locator('main').getByRole('button', { name: 'Me', exact: true }).click();
  await expect(statCard(page, 'Dividends')).toContainText('₹200');
  await expect(holding(page, isMobile(testInfo), 'E2EFAX')).toContainText('₹200');
  await page.getByRole('tab', { name: /^To check/ }).click();
  await expect(page.getByText('Check that the dividends of E2EFAX are')).toBeVisible();
  await expect(page.getByText('is not included')).toHaveCount(0);
});

test('Schedule FA: a failed load can be retried', async ({ page }) => {
  await seedPortfolios(await ensureUser(HOLDINGS_EMAIL), ['Me']);
  let fail = true;
  await page.route('**/rest/v1/fa_rates*', (route) =>
    fail ? route.fulfill({ status: 500, json: {} }) : route.fallback(),
  );
  await useHoldingsSession(page);
  await page.goto('/schedule-fa');
  await expect(page.getByText('Could not load Schedule FA')).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: /try again|retry/i }).click();
  await expect(page.getByText('Nothing to report yet')).toBeVisible();
});
