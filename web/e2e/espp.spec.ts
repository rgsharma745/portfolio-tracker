import { reportFilters } from './support/report-filters';
import {
  adminInsert,
  adminUpsert,
  chooseOption,
  choosePortfolio,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  HOLDINGS_EMAIL,
  screenshot,
  seedPortfolios,
  signInWithMagicLink,
  statCard,
  test,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

test('ESPP reconciles payroll, purchases and a partial sale', async ({ page }, info) => {
  test.setTimeout(60_000);
  const owner = await ensureUser(HOLDINGS_EMAIL);
  await seedPortfolios(owner, ['Me', 'Other']);
  await adminInsert('equity_securities', [
    {
      owner_id: owner,
      name: 'Employee Purchase Example',
      market: 'IN',
      symbol: 'ESMOVE',
      currency: 'INR',
    },
  ]);
  await adminUpsert('stock_price_latest', [
    {
      market: 'IN',
      symbol: 'ESMOVE',
      close: 3000,
      prev_close: 3100,
      price_date: new Date().toISOString().slice(0, 10),
    },
  ]);
  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/espp');
  await page.getByRole('button', { name: 'ESPP actions' }).click();
  await page.getByRole('button', { name: 'Add wallet', exact: true }).click();
  const wallet = page.getByRole('dialog', { name: 'Add ESPP wallet' });
  await chooseOption(wallet.getByLabel('Company'), 'Employee Purchase Example');
  await wallet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(wallet).toBeHidden();
  await expect(page.getByText('ESPP entry saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'ESPP actions' }).click();
  await page.getByRole('button', { name: 'Add offering' }).click();
  const offering = page.getByRole('dialog', { name: 'Add ESPP offering' });
  await offering.getByLabel('Offering name').fill('First cycle');
  await offering.getByLabel('Offering start').click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await offering.getByRole('button', { name: 'Suggest six-month purchase dates' }).click();
  await offering.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(offering).toBeHidden();
  await expect(page.getByText('First cycle', { exact: true })).toBeVisible();
  await page.getByRole('tab', { name: 'Wallet', exact: true }).click();
  await page.getByRole('button', { name: 'ESPP actions' }).click();
  await page.getByRole('button', { name: 'Add wallet entry', exact: true }).click();
  const entry = page.getByRole('dialog', { name: 'Add wallet entry' });
  await entry.getByLabel('Amount (INR)').fill('5000');
  await entry.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(entry).toBeHidden();
  await expect(page.getByRole('region', { name: 'Wallet balance' })).toContainText('₹5,000.00');

  await page.getByRole('tab', { name: 'Purchases', exact: true }).click();
  await page.getByRole('button', { name: 'ESPP actions' }).click();
  await page.getByRole('button', { name: 'Record purchase' }).click();
  const purchase = page.getByRole('dialog', { name: 'Add ESPP purchase' });
  await chooseOption(purchase.getByLabel('Trade currency'), 'USD');
  await purchase.getByLabel('Shares sold for tax').fill('0.5');
  await purchase.getByLabel('Payroll FMV per share').fill('30');
  await purchase.getByLabel('Payroll INR per USD').fill('80');
  await purchase.getByLabel('Shares bought').fill('2');
  await purchase.getByLabel('Purchase price per share').fill('25');
  await purchase.getByLabel('Wallet amount applied').fill('4500');
  await purchase.getByLabel('Linked refund amount').fill('500');
  await purchase.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(purchase.getByLabel('Linked refund date')).toHaveAccessibleDescription(
    'Enter both the refund date and amount.',
  );
  await expect(purchase.getByLabel('Linked refund date')).toBeFocused();
  await purchase.getByLabel('Linked refund date').click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await purchase.getByLabel('Payroll-reported ESPP gain').fill('400');
  await purchase.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(purchase).toBeHidden();
  await expect(page.getByText('Awaiting share delivery')).toBeVisible();
  const implied = page.getByText('Implied funding INR per USD');
  await expect(implied).toBeHidden();
  await page.getByLabel(/^Details for First cycle/).click();
  await expect(implied).toBeVisible();
  await expect(page.getByText('Payroll-reported gain', { exact: true })).toBeVisible();
  const summary = page.getByRole('region', { name: 'ESPP tax summary' });
  await expect(summary).toContainText('₹1,200.00');
  await screenshot(page, 'espp-purchases', info.project.name);
  const filters = reportFilters(page);
  await filters.select('Offering', 'First cycle');
  const refreshedOfferings = page.waitForResponse('**/rest/v1/espp_offerings?*');
  const refresh = page.getByRole('button', { name: 'Refresh data' });
  await refresh.click();
  expect((await refreshedOfferings).ok()).toBe(true);
  await expect(refresh).toHaveAttribute('aria-busy', 'false');
  await filters.selected('Offering', 'First cycle');
  await expect(page.getByText('Awaiting share delivery')).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto('/overview');
  await expect(
    page.getByRole('region', { name: 'Balances' }).getByText('ESPP', { exact: true }),
  ).toBeVisible();

  await page.goto('/espp');
  await expect(statCard(page, 'Current value')).toContainText('₹0');
  await page.getByRole('tab', { name: 'Wallet', exact: true }).click();
  await page.getByText('Reconcile to statement').click();
  await page.getByLabel('Statement closing balance').fill('0');
  await expect(page.getByRole('region', { name: 'Wallet balance' })).toContainText('₹0.00');
  await expect(
    page.getByText('Difference (ledger less statement)', { exact: false }),
  ).toBeVisible();

  await page.getByRole('tab', { name: 'Purchases', exact: true }).click();
  await page.getByRole('button', { name: 'First cycle', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit ESPP purchase' });
  await edit.getByLabel('Actual tax deducted').fill('1180');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(summary).toContainText('₹1,180.00');
  await expect(summary).not.toContainText('Estimated tax');
  await page.getByRole('button', { name: 'First cycle', exact: true }).click();
  await expect(statCard(page, 'Total tax deducted')).toContainText('₹1,180');
  await edit.getByLabel('Shares delivered on').click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toBeHidden();

  await expect(statCard(page, 'Current value')).toContainText('₹4,500');
  await expect(statCard(page, 'Unrealized P&L')).toContainText('₹0');
  await expect(statCard(page, 'Shares held')).toContainText('1.5');
  await expect(statCard(page, 'Cost of shares held')).toContainText('₹4,500');
  await expect(statCard(page, 'Unrealized P&L')).not.toContainText('held');
  await page.getByRole('button', { name: 'First cycle', exact: true }).click();
  await chooseOption(edit.getByLabel('Tax method'), 'Salary deduction');
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toBeHidden();
  await expect(statCard(page, 'Current value')).toContainText('₹6,000');
  await expect(statCard(page, 'Unrealized P&L')).toContainText('+₹1,500');
  await choosePortfolio(page, 'Other');
  await expect(statCard(page, 'Total tax deducted')).not.toContainText('₹1,180');
  await expect(statCard(page, 'Current value')).toContainText('₹0');
  await choosePortfolio(page, 'All');
  await expect(statCard(page, 'Current value')).toContainText('₹6,000');
  const tabs = page.getByRole('tablist', { name: 'ESPP details' });
  const salesTab = tabs.getByRole('tab', { name: 'Sales', exact: true });
  await salesTab.click();
  await expect(salesTab).toHaveAttribute('aria-selected', 'true');
  const salesPanel = page.getByRole('tabpanel', { name: 'Sales' });
  const recordSale = salesPanel.getByRole('button', { name: 'Equity actions' });
  const [tabBar, panel, action] = await Promise.all([
    tabs.boundingBox(),
    salesPanel.boundingBox(),
    recordSale.boundingBox(),
  ]);
  expect(action!.y).toBeGreaterThanOrEqual(tabBar!.y + tabBar!.height);
  expect(action!.x + action!.width).toBeCloseTo(panel!.x + panel!.width, 0);
  await recordSale.click();
  await page.getByRole('button', { name: 'Record sale' }).click();
  const sale = page.getByRole('dialog', { name: 'Add sale' });
  await chooseOption(sale.getByLabel('Company'), 'Employee Purchase Example · IN:ESMOVE');
  await sale.getByLabel('Selling price per share').fill('4000');
  const lot = sale.getByLabel('Acquisition lot');
  await chooseOption(lot, /ESPP · First cycle/);
  await sale.getByLabel('Quantity sold').fill('1');
  await sale.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sale).toBeHidden();
  await page.getByLabel(/^Details for Employee Purchase Example/).click();
  await expect(page.getByText('Lot realized P&L', { exact: true })).toBeVisible();
  await expect(page.getByText('Lot realized P&L', { exact: true }).locator('..')).toContainText(
    '₹1,750',
  );
  await expect(statCard(page, 'Current value')).toContainText('₹3,000');
  await expect(statCard(page, 'Realized P&L')).toContainText('+₹1,750');

  if (info.project.name === 'mobile') {
    await page.setViewportSize({ width: 360, height: 844 });
  }
  await expectNoHorizontalScroll(page);
  await page.goto('/overview');
  await expect(page.locator('.lead b')).toHaveText('-₹100');
  await expect(page.locator('.move').filter({ hasText: 'ESPP' })).toContainText('-₹100');
});
