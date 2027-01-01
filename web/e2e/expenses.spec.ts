import {
  HOLDINGS_EMAIL,
  adminInsert,
  chooseOption,
  choosePortfolio,
  closeToasts,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  isMobile,
  pickDate,
  screenshot,
  seedPortfolios,
  setColorScheme,
  statCard,
  test,
  useHoldingsSession,
} from './support/fixtures';
import { reportFilters } from './support/report-filters';
import type { Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

/**
 * Opens Expenses on a fixed day. The day is in the past because a clock that is ahead would make
 * the session look expired.
 */
async function openOn(page: Page, date: string): Promise<void> {
  await useHoldingsSession(page);
  await page.clock.setFixedTime(new Date(`${date}T09:00:00`));
  await page.goto('/expenses');
  await expect(page.getByRole('heading', { level: 1, name: 'Expenses' })).toBeVisible();
}

const tab = (page: Page, name: string) => page.getByRole('tab', { name, exact: true });
const panel = (page: Page, name: string) => page.getByRole('tabpanel', { name, exact: true });
const period = (page: Page) => page.locator('app-period-nav').getByRole('heading');

async function choose(page: Page, action: string) {
  await page.getByRole('button', { name: 'Expense actions' }).click();
  await page.getByRole('button', { name: action, exact: true }).click();
}

test('Expenses: categories, budget, add, edit and delete', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  await seedPortfolios(await ensureUser(HOLDINGS_EMAIL), ['Me', 'Wife']);
  await openOn(page, '2026-01-01');

  // First visit: tick the categories to start with
  await page.getByRole('button', { name: 'Choose categories' }).click();
  const starter = page.getByRole('dialog', { name: 'Choose categories' });
  await starter.getByLabel('Rent', { exact: true }).uncheck();
  await starter.getByRole('button', { name: /^Add/ }).click();
  await expect(starter).toBeHidden();
  await expect(panel(page, 'Month')).toContainText('No expenses or budgets for January 2026.');

  // A budget for Me, from this month
  await choose(page, 'Categories and budgets');
  const list = page.getByRole('dialog', { name: 'Categories and budgets' });
  await expect(list.getByText('Rent', { exact: true })).toHaveCount(0);
  await list.getByRole('button', { name: 'Edit category Groceries' }).click();
  const category = page.getByRole('dialog', { name: 'Edit category' });
  await category.getByLabel(/Me/).fill('1,000');
  await category.getByRole('button', { name: 'Save' }).click();
  await expect(category).toBeHidden();
  await list.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(list).toBeHidden();
  await closeToasts(page);
  await expect(statCard(page, 'Budget left')).toContainText('₹1,000');

  // An expense, checked before it is saved
  await choose(page, 'Add expense');
  const add = page.getByRole('dialog', { name: 'Add expense' });
  await expect(add.getByLabel('Amount (₹)')).toBeFocused();
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Enter the amount.')).toBeVisible();
  await expect(add.getByText('Choose a category.')).toBeVisible();
  await add.getByLabel('Amount (₹)').fill('1,250.50');
  await chooseOption(add.getByRole('combobox', { name: 'Category' }), 'Groceries');
  await chooseOption(add.getByRole('combobox', { name: 'Paid by' }), 'Debit card');
  await add.getByLabel(/^Note/).fill('E2E weekly shop');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await closeToasts(page);
  await expect(statCard(page, 'Spent')).toContainText('₹1,251');
  await expect(panel(page, 'Month')).toContainText('Over by');

  // Income dated yesterday moves the page to December, a year back
  await choose(page, 'Add income');
  const income = page.getByRole('dialog', { name: 'Add income' });
  await expect(income.getByRole('combobox', { name: 'Paid by' })).toBeHidden();
  await income.getByLabel('Amount (₹)').fill('5000');
  await chooseOption(income.getByRole('combobox', { name: 'Category' }), 'Salary');
  await pickDate(page, income.getByLabel('Date'), '2025-12-31');
  await income.getByRole('button', { name: 'Save' }).click();
  await expect(income).toBeHidden();
  await closeToasts(page);
  await expect(period(page)).toHaveText('December 2025');
  await screenshot(page, 'expenses-past-month', testInfo.project.name);
  await expect(statCard(page, 'Saved')).toContainText('100% of income');
  await expect(statCard(page, 'Budget left')).toContainText('Not set');
  await page.getByRole('button', { name: 'Return to current month' }).click();
  await expect(period(page)).toHaveText('January 2026');

  // From the category to its entry, then correct it and delete it
  const month = panel(page, 'Month');
  await month.getByRole('button', { name: mobile ? /^Groceries/ : 'Groceries entries' }).click();
  await expect(tab(page, 'Entries')).toHaveAttribute('aria-selected', 'true');
  const entries = panel(page, 'Entries');
  await expect(entries).toContainText('E2E weekly shop');
  await expect(entries).toContainText('Debit card');
  const open = () =>
    entries.getByRole('button', { name: mobile ? /^Groceries/ : /^Edit Groceries entry/ }).click();
  await open();
  const edit = page.getByRole('dialog', { name: 'Edit expense' });
  await edit.getByLabel('Amount (₹)').fill('400');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await closeToasts(page);
  await expect(statCard(page, 'Budget left')).toContainText('₹600');
  await open();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit.getByRole('button', { name: 'Delete' }).last().click();
  await expect(edit).toBeHidden();
  await expect(statCard(page, 'Spent')).toContainText('₹0');
  await expectNoHorizontalScroll(page);
});

test('Expenses: recurring items on the last day of February', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  const own = { owner_id: ownerId };
  const [rent, pay] = await adminInsert('expense_categories', [
    { ...own, name: 'Rent', kind: 'expense' },
    { ...own, name: 'Salary', kind: 'income' },
  ]);
  const item = { ...own, portfolio_id: ids['Me'], start_month: '2026-01-01', day_of_month: 31 };
  await adminInsert('recurring_expenses', [
    { ...item, category_id: rent['id'], amount: 20_000, paid_by: 'bank' },
    { ...item, category_id: pay['id'], amount: 80_000 },
  ]);
  await openOn(page, '2026-02-28');

  await tab(page, 'Recurring').click();
  const recurring = panel(page, 'Recurring');
  await expect(recurring).toContainText('2 items are due in February 2026.');
  await expect(recurring).toContainText('28 Feb 2026');
  await recurring.getByRole('button', { name: 'Add all' }).click();
  await expect(statCard(page, 'Spent')).toContainText('₹20,000');
  await expect(statCard(page, 'Saved')).toContainText('75% of income');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(statCard(page, 'Spent')).toContainText('₹0');
  await expect(recurring).toContainText('2 items are due');
  await closeToasts(page);

  // One at a time, also for the month before
  await recurring.getByRole('button', { name: 'Add Rent to February 2026' }).click();
  await expect(recurring).toContainText('Added');
  await closeToasts(page);
  await page.getByRole('button', { name: 'Previous month' }).click();
  await recurring.getByRole('button', { name: 'Add Rent to January 2026' }).click();
  await expect(statCard(page, 'Spent')).toContainText('₹20,000');
  await closeToasts(page);

  // Pause it, and add another from the menu
  await recurring.getByRole('button', { name: 'Edit recurring Salary' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit recurring item' });
  await expect(edit.getByLabel('First date')).toHaveValue(/31 Jan 2026/);
  await edit.getByLabel('Active (turn off to pause)').click();
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(recurring).toContainText('Paused');
  await closeToasts(page);
  await choose(page, 'Add recurring');
  const add = page.getByRole('dialog', { name: 'Add recurring item' });
  await add.getByLabel('Amount (₹)').fill('199');
  await chooseOption(add.getByRole('combobox', { name: 'Category' }), 'Rent');
  await add.getByLabel(/^Note/).fill('E2E parking');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(recurring).toContainText('E2E parking');

  // The year adds both months up and opens one
  await tab(page, 'Year').click();
  await expect(period(page)).toHaveText('2026');
  await expect(statCard(page, 'Spent')).toContainText('₹40,000');
  await panel(page, 'Year')
    .getByRole('button', { name: /^February/ })
    .click();
  await expect(period(page)).toHaveText('February 2026');
  await expect(panel(page, 'Month')).toContainText('Rent');
  if (mobile) await expectNoHorizontalScroll(page);
});

test('Expenses: a link opens the add form once', async ({ page }) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedPortfolios(ownerId, ['Me']);
  await adminInsert('expense_categories', [
    { owner_id: ownerId, name: 'Groceries', kind: 'expense' },
    { owner_id: ownerId, name: 'Salary', kind: 'income' },
  ]);
  await openOn(page, '2026-01-10');

  await page.goto('/expenses?add=expense');
  const add = page.getByRole('dialog', { name: 'Add expense' });
  await expect(add).toBeVisible();
  await expect(page).toHaveURL(/\/expenses$/);
  await add.getByLabel('Amount (₹)').fill('320');
  await chooseOption(add.getByRole('combobox', { name: 'Category' }), 'Groceries');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(statCard(page, 'Spent')).toContainText('₹320');

  // A reload does not open it again
  await page.reload();
  await expect(statCard(page, 'Spent')).toContainText('₹320');
  await expect(add).toBeHidden();

  await page.goto('/expenses?add=income');
  await expect(page.getByRole('dialog', { name: 'Add income' })).toBeVisible();
});

test('Expenses: long lists, filters and portfolios', async ({ page }, testInfo) => {
  test.slow(); // screenshots of every tab in both themes
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  const own = { owner_id: ownerId };
  const names = ['Groceries', 'Dining out', 'Rent', 'Transport', 'Shopping', 'Health', 'Travel'];
  names.push('Education', 'Household bills', 'Household help', 'Subscriptions', 'Gifts');
  const saved = await adminInsert('expense_categories', [
    ...names.map((name) => ({ ...own, name, kind: 'expense' })),
    { ...own, name: 'Salary', kind: 'income' },
  ]);
  const categoryId = (name: string) => saved.find((c) => c['name'] === name)?.['id'];
  const [card] = await adminInsert('credit_cards', [
    { ...own, portfolio_id: ids['Me'], name: 'E2E Card', bill_day: 1, due_day: 20 },
  ]);
  const pad = (n: number) => String(n).padStart(2, '0');
  const mine = { ...own, portfolio_id: ids['Me'] };
  await adminInsert(
    'expense_entries',
    [1, 2, 3].flatMap((month) => [
      ...Array.from({ length: 36 }, (_, i) => ({
        ...own,
        portfolio_id: i % 4 ? ids['Me'] : ids['Wife'],
        category_id: categoryId(names[i % names.length]),
        spent_on: `2026-${pad(month)}-${pad(1 + (i % 28))}`,
        amount: 180 + i * 97.5,
        paid_by: i % 3 ? 'upi' : 'card',
        card_id: i % 3 ? null : card['id'],
        note: i % 5 ? null : 'Sample note about this purchase',
      })),
      {
        ...mine,
        category_id: categoryId('Salary'),
        spent_on: `2026-${pad(month)}-01`,
        amount: 180_000,
      },
    ]),
  );
  await adminInsert(
    'expense_budgets',
    names.slice(0, 9).map((name, i) => ({
      ...mine,
      category_id: categoryId(name),
      from_month: '2026-01-01',
      amount: 4000 + i * 900,
    })),
  );
  await adminInsert(
    'recurring_expenses',
    names.map((name, i) => ({
      ...mine,
      category_id: categoryId(name),
      amount: 500 + i * 250,
      day_of_month: 2 * i + 1,
      start_month: i === 11 ? '2026-05-01' : '2026-01-01',
      is_active: i !== 4,
      paid_by: 'upi',
      note: i % 3 ? null : 'Sample plan',
    })),
  );
  await openOn(page, '2026-03-15');

  for (const theme of ['light', 'dark'] as const) {
    await setColorScheme(page, theme);
    for (const name of ['Month', 'Entries', 'Recurring', 'Year']) {
      await tab(page, name).click();
      await expect(panel(page, name)).toContainText('Groceries');
      await expectNoHorizontalScroll(page);
      await screenshot(page, `expenses-${name.toLowerCase()}-${theme}`, testInfo.project.name);
    }
  }
  await setColorScheme(page, 'light');

  // The tab strip and its commands stay in place on every tab
  await expect(tab(page, 'Month')).toBeVisible();
  const spent = statCard(page, 'Spent').locator('.stat-value');
  await tab(page, 'Entries').click();
  await expect(period(page)).toHaveText('March 2026'); // the year's total is gone
  const all = await spent.textContent();
  await choosePortfolio(page, 'Wife');
  await expect(spent).not.toHaveText(all ?? '');
  await expect(statCard(page, 'Income')).toContainText('₹0');
  await expect(statCard(page, 'Budget left')).toContainText('Not set');
  await choosePortfolio(page, 'All');
  await expect(spent).toHaveText(all ?? '');

  const filters = reportFilters(page);
  const entries = panel(page, 'Entries');
  await filters.select('Paid by', 'E2E Card · Me');
  await expect(entries).not.toContainText('Salary');
  await expect(entries).toContainText('E2E Card');
  await filters.clear();
  await expect(entries).toContainText('Salary');

  if (mobile) {
    await page.setViewportSize({ width: 360, height: 800 });
    for (const name of ['Month', 'Entries', 'Recurring', 'Year']) {
      await tab(page, name).click();
      await expectNoHorizontalScroll(page);
    }
  }
});
