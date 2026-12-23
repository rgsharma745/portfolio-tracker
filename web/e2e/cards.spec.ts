import { reportFilters } from './support/report-filters';
import type { Locator } from '@playwright/test';
import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  ensureUser,
  expectNoHorizontalScroll,
  isMobile,
  previewScreenshots,
  seedPortfolios,
  useHoldingsSession,
  statCard,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

/** Local calendar dates, as the app uses them. */
const local = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const now = new Date();
const daysFromNow = (n: number) =>
  local(new Date(now.getFullYear(), now.getMonth(), now.getDate() + n));
const monthStart = (offset: number) =>
  local(new Date(now.getFullYear(), now.getMonth() + offset, 1));

test('cards: summary, earlier bills, create, enter amount, mark paid', async ({
  page,
}, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  const cards = await adminInsert('credit_cards', [
    { owner_id: ownerId, portfolio_id: ids['Me'], name: 'E2E Rewards', bill_day: 14, due_day: 3 },
    { owner_id: ownerId, portfolio_id: ids['Me'], name: 'E2E Travel', bill_day: 1, due_day: 20 },
    { owner_id: ownerId, portfolio_id: ids['Me'], name: 'E2E Dayless' },
  ]);
  const card = Object.fromEntries(cards.map((c) => [c['name'], c['id']]));
  await adminInsert('card_bills', [
    {
      owner_id: ownerId,
      card_id: card['E2E Rewards'],
      statement_month: monthStart(-1),
      due_date: daysFromNow(-2),
      amount: 5000,
    },
    {
      owner_id: ownerId,
      card_id: card['E2E Travel'],
      statement_month: monthStart(0),
      // Tomorrow is always before the generated Rewards bill, due on the 3rd of next month.
      due_date: daysFromNow(1),
      amount: 42000,
    },
  ]);

  await useHoldingsSession(page);
  await page.goto('/cards');

  await expect(statCard(page, 'Total pending')).toContainText('₹47,000');
  const actions = page.getByRole('button', { name: 'Card actions' });
  await actions.click();
  await expect(page.getByRole('button', { name: 'Add card' })).toBeVisible();
  await page.keyboard.press('Escape');
  const overdue = statCard(page, 'Overdue');
  await expect(overdue).toContainText('E2E Rewards');
  await expect(overdue).toContainText('₹5,000 · 2 days overdue');
  await expect(overdue.locator('.stat-value')).toHaveClass(/app-down/);

  const earlier = page.getByRole('region', { name: 'Earlier unpaid bills', exact: true });
  await expect(earlier).toContainText('E2E Rewards');
  await expect(earlier).toContainText('Overdue');
  await expectNoHorizontalScroll(page);

  const totals = page.locator('.month-totals dd');
  await expect(totals).toHaveText(['₹42,000', '₹0', '₹42,000']);
  const viewport = page.viewportSize();
  if (viewport && isMobile(testInfo)) {
    for (const width of [360, viewport.width]) {
      await page.setViewportSize({ ...viewport, width });
      const cells = await page.locator('.month-totals > div').evaluateAll((columns) =>
        columns.map((column) => {
          const box = column.getBoundingClientRect();
          const offsets = Array.from(column.children, (element) => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const text = range.getBoundingClientRect();
            return Math.abs(text.x + text.width / 2 - (box.x + box.width / 2));
          });
          return { width: box.width, offsets };
        }),
      );
      expect(cells).toHaveLength(3);
      for (const cell of cells) {
        expect(Math.abs(cell.width - cells[0].width)).toBeLessThan(1);
        expect(Math.max(...cell.offsets)).toBeLessThan(2);
      }
      await expectNoHorizontalScroll(page);
    }
  }
  const tabs = page.getByRole('tablist', { name: 'Card bills' });
  await expect(tabs.getByRole('tab', { name: 'Monthly', selected: true })).toBeVisible();
  await tabs.getByRole('tab', { name: 'Yearly' }).click();
  await expect(page.getByRole('tabpanel', { name: 'Yearly' })).toBeVisible();
  const breakdown = page.getByRole('region', { name: 'Monthly breakdown' });
  const monthButtons = breakdown.locator('button.detail-link, button.app-ledger-card');
  await expect(monthButtons).toHaveCount(12);
  await expect(monthButtons.first()).toContainText('January');
  await expect(monthButtons.last()).toContainText('December');
  await expect(statCard(page, 'Billed')).toContainText(
    now.getMonth() === 0 ? '₹42,000' : '₹47,000',
  );
  await expectNoHorizontalScroll(page);
  if (viewport && isMobile(testInfo)) {
    await page.setViewportSize({ ...viewport, width: 360 });
    for (const name of ['Previous year', 'Next year']) {
      const arrow = page.getByRole('button', { name });
      expect((await arrow.boundingBox())?.width).toBeGreaterThanOrEqual(44);
    }
    await expectNoHorizontalScroll(page);
    await page.setViewportSize(viewport);
  }
  await previewScreenshots(page, 'cards-year', testInfo.project.name);
  const filters = reportFilters(page);
  await filters.select('Card', 'E2E Travel');
  await expect(statCard(page, 'Billed')).toContainText('₹42,000');
  await filters.clear();
  await page.getByRole('button', { name: 'Next year' }).click();
  await expect(breakdown).toContainText('No bills for ' + (now.getFullYear() + 1));
  await expect(monthButtons).toHaveCount(12);
  await page.getByRole('button', { name: 'Previous year' }).click();
  await expect(breakdown).toContainText('awaiting statement');
  await monthButtons.nth(now.getMonth()).click();
  await expect(totals).toHaveText(['₹42,000', '₹0', '₹42,000']);
  await page.getByRole('button', { name: 'Next month' }).click();
  await expect(totals).toHaveText(['₹0', '₹0', '₹0']);
  await previewScreenshots(page, 'cards-next-month', testInfo.project.name);
  await expect(page.getByText(/No bills yet/)).toBeVisible();
  await page.getByRole('button', { name: 'Return to current month', exact: true }).click();
  await expect(page.getByText(/No bills yet/)).toBeHidden();
  await previewScreenshots(page, 'card-overview', testInfo.project.name);

  // Create this month's bills: Rewards gets one, Travel already has one, Dayless is skipped
  await actions.click();
  await page.getByRole('button', { name: "Create this month's bills" }).click();
  await expect(page.getByRole('alert').filter({ hasText: /Created 1 bill/ })).toBeVisible();
  await expect(page.getByText(/Skipped E2E Dayless/)).toBeVisible();
  await actions.click();
  await expect(page.getByRole('dialog', { name: 'Card actions' }).getByRole('button')).toHaveText([
    'Add card',
  ]);
  await page.keyboard.press('Escape');
  const month = page.getByRole('region', { name: /^Bills for / }).and(page.locator('section'));
  await expect(month).toContainText('Awaiting statement');
  await expect(totals).toHaveText(['₹42,000', '₹0', '₹42,000']);
  await expect(month.getByRole('heading')).toHaveText('Bills');
  if (!isMobile(testInfo)) {
    const columnPositions = (region: Locator) =>
      region
        .getByRole('columnheader')
        .evaluateAll((headers) =>
          headers.map((header) => Math.round(header.getBoundingClientRect().x)),
        );
    expect(await columnPositions(month)).toHaveLength(7);
    expect(await columnPositions(month)).toEqual(await columnPositions(earlier));
  }
  await expect(page.getByRole('alert').filter({ hasText: /Created 1 bill/ })).toBeHidden();
  await previewScreenshots(page, 'cards', testInfo.project.name);

  // Enter this month's amount for Rewards (the card list is sorted, so pick by name)
  const editRewards = month.getByRole('button', { name: 'Enter amount for E2E Rewards bill' });
  await editRewards.click();
  const dialog = page.getByRole('dialog', { name: /E2E Rewards ·/ });
  if (isMobile(testInfo)) {
    await expect(dialog.getByLabel('Notes (optional)')).toHaveCSS('font-size', '16px');
  }
  await dialog.getByLabel('Statement amount (₹)').fill('2,500');
  await dialog.getByLabel('Paid so far (₹)').fill('500');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('alert').filter({ hasText: 'Card bill saved' })).toBeVisible();
  await expect(totals).toHaveText(['₹44,500', '₹500', '₹44,000']);
  await expect(statCard(page, 'Total pending')).toContainText('₹49,000');
  await expect(statCard(page, 'Awaiting statement')).toContainText('0');

  // Mark the overdue bill paid: next due moves on
  const editTravel = month.getByRole('button', { name: 'Edit E2E Travel bill' });
  await expect(editTravel).toHaveText('Edit');
  await editTravel.click();
  const travelDialog = page.getByRole('dialog', { name: /E2E Travel ·/ });
  await expect(travelDialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(travelDialog).toBeHidden();
  const markPaid = earlier.getByRole('button', { name: 'Mark paid: E2E Rewards' });
  const paidToast = page.getByRole('alert').filter({ hasText: 'Bill marked as paid' });
  await markPaid.click();
  await expect(paidToast).toBeVisible();
  await expect(earlier).toBeHidden();

  // A mistaken tap can be undone from the toast
  await paidToast.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Change undone' })).toBeVisible();
  await expect(statCard(page, 'Overdue')).toContainText('E2E Rewards');
  await expect(statCard(page, 'Total pending')).toContainText('₹49,000');
  await markPaid.click();
  await expect(earlier).toBeHidden();
  const nextDue = statCard(page, 'Next due');
  await expect(statCard(page, 'Total pending')).toContainText('₹44,000');
  await expect(nextDue).toContainText('E2E Travel');

  // Last month shows the paid bill
  await page.getByRole('button', { name: 'Previous month' }).click();
  await expect(month.locator('p-tag').filter({ hasText: /^Paid$/ })).toBeVisible();
  await expect(totals).toHaveText(['₹5,000', '₹5,000', '₹0']);
  await expect(month.getByRole('button', { name: 'Edit E2E Rewards bill' })).toBeVisible();
  await expect(month.getByRole('button', { name: /Mark paid/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Return to current month' }).click();

  // Give Dayless its days, then its bill can be created
  await page.getByRole('button', { name: 'Edit card E2E Dayless' }).click();
  const cardDialog = page.getByRole('dialog', { name: 'Edit card' });
  await expect(cardDialog.locator('#card-portfolio')).toBeDisabled();
  await cardDialog.getByLabel('Statement day').fill('5');
  await cardDialog.getByLabel('Due day').fill('25');
  await cardDialog.getByRole('button', { name: 'Save' }).click();
  await expect(cardDialog).toBeHidden();
  await actions.click();
  await page.getByRole('button', { name: "Create this month's bills" }).click();
  await expect(page.getByText(/Created 1 bill/)).toBeVisible();
});
