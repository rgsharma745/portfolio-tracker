import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  ensureUser,
  expectNoHorizontalScroll,
  screenshot,
  seedPortfolios,
  signInWithMagicLink,
  statCard,
  isMobile,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

test('savings: total, update time, and one edit action', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  const originalUpdate = '2025-11-10T12:00:00+00:00';
  await adminInsert('savings_accounts', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      bank: 'E2E Bank A',
      balance: 300000,
      updated_at: originalUpdate,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      bank: 'E2E Bank B',
      balance: 100000,
      updated_at: originalUpdate,
    },
  ]);

  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/savings');
  const accounts = page.getByRole('list', { name: 'Savings accounts' });
  await expect(statCard(page, 'Total savings')).toContainText(mobile ? '₹4L' : '₹4,00,000');
  await expect(statCard(page, 'Accounts')).toHaveCount(0);
  await expect(statCard(page, 'Largest account')).toHaveCount(0);
  await expect(accounts).not.toContainText('% of total');
  for (const account of await accounts.getByRole('listitem').all()) {
    await expect(account.getByRole('button')).toHaveCount(1);
  }
  const bankB = accounts.getByRole('listitem').filter({ hasText: 'E2E Bank B' });
  const updated = bankB.locator('time');
  await expect(bankB).toContainText('Last updated');
  await expect(updated).toBeVisible();
  await expect(updated).toHaveAttribute('datetime', originalUpdate);
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'savings', testInfo.project.name);

  await bankB.getByRole('button', { name: /^Edit E2E Bank B, balance/ }).click();
  const edit = page.getByRole('dialog', { name: 'Edit account' });
  const balance = edit.getByLabel('Balance (₹)');
  await balance.fill('abc');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('Enter a number, e.g. 125000.50.')).toBeVisible();
  await balance.fill('5,00,000');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  // Re-sorted by balance: B is now the largest
  await expect(accounts.getByRole('listitem').first()).toContainText('E2E Bank B');
  await expect(updated).not.toHaveAttribute('datetime', originalUpdate);
  await expect(statCard(page, 'Total savings')).toContainText(mobile ? '₹8L' : '₹8,00,000');

  // Add, then delete
  await page.getByRole('button', { name: 'Savings actions' }).click();
  await page.getByRole('button', { name: 'Add account' }).click();
  const add = page.getByRole('dialog', { name: 'Add account' });
  await add.getByLabel('Bank or account').fill('E2E Bank C');
  await add.getByLabel('Balance (₹)').fill('1000');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(accounts).toContainText('E2E Bank C');
  await page.getByRole('button', { name: /^Edit E2E Bank C, balance/ }).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(accounts).not.toContainText('E2E Bank C');
});
