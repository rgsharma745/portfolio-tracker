import {
  adminInsert,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  HOLDINGS_EMAIL,
  isMobile,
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
  const [{ id: company }] = await adminInsert('equity_securities', [
    {
      owner_id: owner,
      name: 'Employee Purchase Example',
      market: 'PRIVATE',
      currency: 'INR',
      private_price: 3000,
      private_price_date: '2025-01-01',
    },
  ]);
  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/employee-equity');
  await page.getByRole('button', { name: 'ESPP', exact: true }).click();
  await page.getByRole('button', { name: 'Add wallet', exact: true }).click();
  const wallet = page.getByRole('dialog', { name: 'Add ESPP wallet' });
  await wallet.getByLabel('Company').selectOption(company);
  await wallet.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(wallet).toBeHidden();
  await page.getByRole('button', { name: 'Add offering' }).click();
  const offering = page.getByRole('dialog', { name: 'Add ESPP offering' });
  await offering.getByLabel('Offering name').fill('First cycle');
  await offering.getByLabel('Offering start').click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await offering.getByRole('button', { name: 'Suggest six-month purchase dates' }).click();
  await offering.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(offering).toBeHidden();
  await expect(page.getByText('First cycle', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await page.getByRole('button', { name: 'Add wallet entry', exact: true }).click();
  const entry = page.getByRole('dialog', { name: 'Add wallet entry' });
  await entry.getByLabel('Amount (INR)').fill('5000');
  await entry.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(entry).toBeHidden();
  await expect(page.getByRole('region', { name: 'Wallet balance' })).toContainText('₹5,000.00');

  await page.getByRole('button', { name: 'Purchases', exact: true }).click();
  await page.getByRole('button', { name: 'Record purchase' }).click();
  const purchase = page.getByRole('dialog', { name: 'Add ESPP purchase' });
  await purchase.getByLabel('Trade currency').selectOption('USD');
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
  await expect(page.getByText('Implied funding INR per USD')).toBeVisible();
  await expect(page.getByText('Payroll-reported gain', { exact: true })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.goto('/overview');
  await expect(page.getByText('ESPP awaiting delivery')).toBeVisible();

  await page.goto('/employee-equity');
  await expect(statCard(page, 'Current value')).toContainText('₹0');
  await page.getByRole('button', { name: 'ESPP', exact: true }).click();
  await page.getByRole('button', { name: 'Wallet', exact: true }).click();
  await page.getByText('Reconcile to statement').click();
  await page.getByLabel('Statement closing balance').fill('0');
  await expect(page.getByRole('region', { name: 'Wallet balance' })).toContainText('₹0.00');
  await expect(
    page.getByText('Difference (ledger less statement)', { exact: false }),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Purchases', exact: true }).click();
  await page.getByRole('button', { name: 'First cycle', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit ESPP purchase' });
  await edit.getByLabel('Shares delivered on').click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await edit.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(edit).toBeHidden();

  const grants = page.getByRole('button', { name: 'Grants', exact: true });
  const selectPortfolio = async (name: 'Other' | 'All') => {
    if (isMobile(info)) {
      await page
        .getByRole('group', { name: 'Portfolio', exact: true })
        .getByRole('button', { name, exact: true })
        .click();
    } else {
      await page.getByRole('combobox', { name: 'Portfolio', exact: true }).click();
      await page.getByRole('option', { name, exact: true }).click();
    }
  };
  await grants.click();
  await expect(statCard(page, 'Current value')).toContainText('₹6,000');
  await expect(statCard(page, 'Unrealized P&L')).toContainText('+₹1,500');
  await page.getByLabel('Grant type', { exact: true }).selectOption('RSU');
  await expect(statCard(page, 'Current value')).toContainText('₹0');
  await page.getByLabel('Grant type', { exact: true }).selectOption('');
  await selectPortfolio('Other');
  await expect(statCard(page, 'Current value')).toContainText('₹0');
  await selectPortfolio('All');
  await expect(statCard(page, 'Current value')).toContainText('₹6,000');
  await page.getByRole('button', { name: 'ESPP', exact: true }).click();

  await page.getByRole('button', { name: 'View ESPP sales' }).click();
  await page.getByRole('button', { name: 'Record sale' }).click();
  const sale = page.getByRole('dialog', { name: 'Add sale' });
  await sale.getByLabel('Company').selectOption(company);
  await sale.getByLabel('Selling price per share').fill('4000');
  const lot = sale.getByLabel('Acquisition lot');
  await lot.selectOption({
    label: (await lot.getByRole('option', { name: /ESPP · First cycle/ }).textContent())!.trim(),
  });
  await sale.getByLabel('Quantity sold').fill('1');
  await sale.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(sale).toBeHidden();
  await page.locator('summary[aria-label="Details for Employee Purchase Example"]').click();
  await expect(page.getByText('Lot realized P&L', { exact: true })).toBeVisible();
  await expect(page.getByText('Lot realized P&L', { exact: true }).locator('..')).toContainText(
    '₹1,750',
  );
  await grants.click();
  await expect(statCard(page, 'Current value')).toContainText('₹3,000');
  await expect(statCard(page, 'Realized P&L')).toContainText('+₹1,750');

  if (info.project.name === 'mobile') {
    await page.setViewportSize({ width: 360, height: 844 });
  }
  await expectNoHorizontalScroll(page);
});
