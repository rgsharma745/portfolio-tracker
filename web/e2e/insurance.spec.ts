import {
  HOLDINGS_EMAIL,
  adminInsert,
  chooseOption,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  isMobile,
  pickDate,
  screenshot,
  seedPortfolios,
  statCard,
  test,
  useHoldingsSession,
} from './support/fixtures';
import { reportFilters } from './support/report-filters';
import type { Page } from '@playwright/test';

test.use({ storageState: { cookies: [], origins: [] } });

const pad = (n: number) => String(n).padStart(2, '0');
/** Local `YYYY-MM-DD`, `offset` days from today and `years` later. */
const day = (offset: number, years = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const last = new Date(d.getFullYear() + years, d.getMonth() + 1, 0).getDate();
  return `${d.getFullYear() + years}-${pad(d.getMonth() + 1)}-${pad(Math.min(d.getDate(), last))}`;
};
const label = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

/** One policy: its table row, or its card on phones. */
const entry = (page: Page, name: string, mobile: boolean) =>
  mobile
    ? page.getByRole('article', { name })
    : page.getByRole('row').filter({ has: page.getByRole('button', { name: `Edit ${name}` }) });

test('Insurance: add a policy, mark it paid, undo, edit and delete', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedPortfolios(ownerId, ['Me', 'Wife']); // cascades: no policies

  await useHoldingsSession(page);
  await page.goto('/insurance');
  await expect(page.getByRole('heading', { level: 1, name: 'Insurance' })).toBeVisible();

  await page.getByRole('button', { name: 'Add policy' }).click();
  const add = page.getByRole('dialog', { name: 'Add policy' });
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Enter the insurer, e.g. LIC.')).toBeVisible();
  await expect(add.getByText('Enter the cover amount.')).toBeVisible();
  await expect(add.getByText('Pick the start date.')).toBeVisible();
  await expect(add.getByText(/^Pick the next premium date/)).toBeVisible();

  // Fields follow the type and how the premium is paid
  await expect(add.getByLabel('Expected maturity amount (₹, optional)')).toBeHidden();
  await chooseOption(add.getByRole('combobox', { name: 'Type' }), 'Life savings');
  await expect(add.getByLabel('Expected maturity amount (₹, optional)')).toBeVisible();
  await expect(add.getByLabel('Final premium (optional)')).toHaveAccessibleDescription(
    'When premiums stop, not when you last paid.',
  );
  await chooseOption(add.getByRole('combobox', { name: 'Paid' }), 'One time');
  await expect(add.getByLabel('Next premium due')).toBeHidden();
  await chooseOption(add.getByRole('combobox', { name: 'Paid' }), 'Yearly');
  await chooseOption(add.getByRole('combobox', { name: 'Type' }), 'Health');
  await expect(add.getByLabel('Expected maturity amount (₹, optional)')).toBeHidden();

  await add.getByLabel('Insurer').fill('E2E Health');
  await add.getByLabel('Plan (optional)').fill('Family floater');
  await add.getByLabel('Policy number (optional)').fill('E2E-4321');
  await add.getByLabel('Cover amount (₹)').fill('15,00,000');
  await add.getByLabel('Premium with GST (₹)').fill('28600');
  await pickDate(page, add.getByLabel('Start date'), day(-355));
  await pickDate(page, add.getByLabel('Next premium due'), day(10));
  await pickDate(page, add.getByLabel('Cover ends (optional)'), day(10));
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();

  const health = entry(page, 'E2E Health', mobile);
  await expect(health).toContainText('Due soon');
  await expect(health).toContainText('in 10 days');
  await expect(health).toContainText('₹15,00,000');
  await expect(health).toContainText('₹28,600');
  await expect(statCard(page, 'Health cover')).toContainText('1 policy');
  await expect(statCard(page, 'Life cover')).toContainText('No policies');
  await expect(statCard(page, 'Next premium')).toContainText('E2E Health · in 10 days');

  // The policy number shows only when asked for
  await expect(health).not.toContainText('E2E-4321');
  await health.getByRole('button', { name: 'Show policy number of E2E Health' }).click();
  await expect(health).toContainText('E2E-4321');

  // Paying the renewal moves the due date and the end of the cover by a year
  await health.getByRole('button', { name: 'Mark paid: E2E Health' }).click();
  const toast = page.getByRole('alert').filter({ hasText: 'Premium paid, next due' });
  await expect(toast).toBeVisible();
  await expect(health.getByText(label(day(10, 1)))).toHaveCount(2);
  await expect(health).toContainText('Active');
  await expect(health.getByRole('button', { name: /^Mark paid/ })).toBeHidden();
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(health).toContainText('in 10 days');
  await expect(health.getByText(label(day(10)))).toHaveCount(2);
  // On phones the message covers the card's buttons
  const undone = page.getByRole('alert').filter({ hasText: 'Change undone' });
  await undone.getByRole('button', { name: 'Close' }).click();
  await expect(undone).toBeHidden();

  await health.getByRole('button', { name: 'Edit E2E Health' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit policy' });
  await expect(edit.locator('#ins-portfolio')).toBeDisabled();
  await edit.getByLabel('Premium with GST (₹)').fill('30000');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(health).toContainText('₹30,000');

  await health.getByRole('button', { name: 'Edit E2E Health' }).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(edit).toBeHidden();
  await expect(page.getByText('No insurance policies yet')).toBeVisible();
});

test('Insurance: a used Undo message does not come back', async ({ page }) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await adminInsert('insurance_policies', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      policy_type: 'health',
      insurer: 'E2E Health',
      cover_amount: 1500000,
      premium: 28600,
      premium_frequency: 'yearly',
      start_date: day(-355),
      next_due_date: day(10),
      end_date: day(10),
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/insurance');
  await page.getByRole('button', { name: 'Mark paid: E2E Health' }).click();

  // The pointer leaves the message while it fades out, then rests on it.
  const paid = page.locator('.p-toast-message').filter({ hasText: 'Premium paid' });
  await paid.evaluate((toast) => {
    new MutationObserver((_, observer) => {
      if (!toast.className.includes('leave')) return;
      observer.disconnect();
      toast.dispatchEvent(new MouseEvent('mouseleave'));
      toast.dispatchEvent(new MouseEvent('mouseenter'));
    }).observe(toast, { attributeFilter: ['class'] });
  });
  await paid.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Change undone' })).toBeVisible();
  await expect(paid).toBeHidden();
});

test('Insurance: a long list sorts by due date, filters by type and separates ended policies', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  const base = {
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    policy_type: 'savings',
    plan_name: 'Sample Endowment with a long plan name',
    policy_number: 'E2E-0001',
    cover_amount: 1000000,
    premium: 24250,
    premium_frequency: 'half_yearly',
    start_date: day(-900),
    next_due_date: null as string | null,
    end_date: day(3000),
    maturity_amount: 1650000 as number | null,
  };
  const other = { ...base, maturity_amount: null, premium_frequency: 'yearly' };
  await adminInsert('insurance_policies', [
    ...Array.from({ length: 14 }, (_, i) => ({
      ...base,
      insurer: `E2E Life ${pad(i + 1)}`,
      next_due_date: day(40 + i * 5),
    })),
    { ...other, policy_type: 'term', insurer: 'E2E Late', next_due_date: day(-3) },
    {
      ...other,
      policy_type: 'health',
      insurer: 'E2E Health',
      portfolio_id: ids['Wife'],
      next_due_date: day(10),
      end_date: day(10),
    },
    { ...base, insurer: 'E2E Paid up' },
    { ...base, insurer: 'E2E Matured', end_date: day(-20) },
  ]);

  await useHoldingsSession(page);
  await page.goto('/insurance');
  await expect(statCard(page, 'Next premium')).toContainText('E2E Late · 3 days overdue');
  const edits = page.getByRole('button', { name: /^Edit E2E/ });
  await expect(edits).toHaveCount(17);
  await expect(edits.nth(0)).toHaveAccessibleName('Edit E2E Late');
  await expect(edits.nth(1)).toHaveAccessibleName('Edit E2E Health');
  await expect(edits.last()).toHaveAccessibleName('Edit E2E Paid up');
  await expect(entry(page, 'E2E Late', mobile)).toContainText('Overdue');
  const paidUp = entry(page, 'E2E Paid up', mobile);
  await expect(paidUp).toContainText('Paid up');
  await expect(paidUp.getByRole('button', { name: /^Mark paid/ })).toBeHidden();
  await expectNoHorizontalScroll(page);
  if (!mobile) {
    // The long table scrolls in its own box, so the page keeps the toolbar in view.
    const box = await page.getByRole('region', { name: /scroll area$/ }).boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  await screenshot(page, 'insurance', testInfo.project.name);
  await page.screenshot({
    path: `test-results/screens/insurance-view-${testInfo.project.name}.png`,
  });

  const filters = reportFilters(page);
  await filters.select('Type', 'Health');
  await expect(edits).toHaveCount(1);
  await expect(entry(page, 'E2E Health', mobile)).toBeVisible();
  await filters.select('Type', 'All types');
  await expect(edits).toHaveCount(17);

  await page.getByRole('tab', { name: 'Ended' }).click();
  await expect(edits).toHaveCount(1);
  await expect(entry(page, 'E2E Matured', mobile)).toContainText('Ended');
  await expectNoHorizontalScroll(page);
});
