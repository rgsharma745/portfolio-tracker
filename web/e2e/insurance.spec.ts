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

  const paidThisYear = page.locator('app-stat-card').filter({ hasText: /Paid in FY/ });
  // On phones this message would cover the card's buttons, and the pointer resting on it keeps it up
  const saved = page.getByRole('alert').filter({ hasText: 'Policy saved' });
  await saved.getByRole('button', { name: 'Close' }).click();
  await expect(saved).toBeHidden();

  // Paying the renewal moves the due date and the end of the cover by a year
  await health.getByRole('button', { name: 'Mark paid: E2E Health' }).click();
  const pay = page.getByRole('dialog', { name: 'Mark paid: E2E Health' });
  await expect(pay).toContainText(`For the premium due on ${label(day(10))}.`);
  await expect(pay.getByLabel('Paid on')).toHaveValue(label(day(0)));
  await expect(pay.getByLabel('Amount with GST (₹)')).toHaveValue('28600');
  await pay.getByRole('button', { name: 'Mark paid' }).click();
  await expect(pay).toBeHidden();
  await expect(health.getByRole('button', { name: 'Payments of E2E Health' })).toBeFocused();
  const toast = page.getByRole('alert').filter({ hasText: 'Premium paid, next due' });
  await expect(toast).toBeVisible();
  await expect(health.getByText(label(day(10, 1)))).toHaveCount(2);
  await expect(health).toContainText('Active');
  await expect(health.getByRole('button', { name: /^Mark paid/ })).toBeHidden();
  await expect(paidThisYear).toContainText('₹28,600');
  await toast.getByRole('button', { name: 'Undo' }).click();
  await expect(health).toContainText('in 10 days');
  await expect(paidThisYear).toContainText('No payments');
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

test('Insurance: record past premiums, then add, correct and delete a payment', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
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
      start_date: day(10, -4),
      next_due_date: day(10),
      end_date: day(10),
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/insurance');
  const open = page.getByRole('button', { name: 'Payments of E2E Health' });
  await open.click();
  const list = page.getByRole('dialog', { name: 'Payments: E2E Health' });
  await expect(list).toContainText('No payments recorded yet.');
  await expect(list).toContainText('4 past premiums are not recorded.');

  // Fill in the premiums before the one due, with one amount corrected and one left out
  await list.getByRole('button', { name: 'Add past premiums' }).click();
  const past = page.getByRole('dialog', { name: 'Add past premiums' });
  const amount = (iso: string) => past.getByLabel(`Amount paid for ${label(iso)} (₹)`);
  await expect(amount(day(10, -4))).toHaveValue('28600');
  await expect(amount(day(10))).toBeHidden();
  await amount(day(10, -4)).fill('0');
  await past.getByRole('checkbox', { name: label(day(10, -3)) }).uncheck();
  await past.getByRole('button', { name: 'Add 3 payments' }).click();
  await expect(past.getByText('Must be more than zero.')).toBeVisible();
  await expectNoHorizontalScroll(page);
  await amount(day(10, -4)).fill('21,000');
  await past.getByRole('button', { name: 'Add 3 payments' }).click();
  await expect(past).toBeHidden();
  await expect(list).toContainText('₹78,200');
  await expect(list).toContainText('3 payments');
  await expect(list).toContainText('1 past premium is not recorded.');
  // Nothing is cut off beside the amounts
  const box = await list.boundingBox();
  const pencil = await list
    .getByRole('button', { name: /^Edit payment of/ })
    .first()
    .boundingBox();
  expect(pencil!.x + pencil!.width).toBeLessThanOrEqual(box!.x + box!.width);

  // A typed payment covers the premium nearest to it
  await list.getByRole('button', { name: 'Add payment' }).click();
  const add = page.getByRole('dialog', { name: 'Add payment' });
  await expect(add).toContainText('use Mark paid instead');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Pick the payment date.')).toBeVisible();
  await pickDate(page, add.getByLabel('Paid on'), day(5, -3));
  await add.getByLabel('Amount with GST (₹)').fill('24000');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(list).toContainText('₹1,02,200');
  await expect(list).not.toContainText('not recorded');

  const typed = list.getByRole('button', { name: `Edit payment of ${label(day(5, -3))}` });
  await typed.click();
  const edit = page.getByRole('dialog', { name: 'Edit payment' });
  await edit.getByLabel('Amount with GST (₹)').fill('25000');
  // It can name its premium, but only one payment can, and never the premium due next
  const due = edit.getByLabel('Premium due');
  await expect(due).toHaveValue('');
  await pickDate(page, due, day(10));
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('Use Mark paid for that one.')).toBeVisible();
  await pickDate(page, due, day(10, -2));
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('Another payment is already recorded')).toBeVisible();
  await pickDate(page, due, day(10, -3));
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(list).toContainText(label(day(10, -3)));
  await expect(list).toContainText('₹1,03,200');
  await typed.click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(list).toContainText('₹78,200');

  await list.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(list).toBeHidden();
  await expect(open).toBeFocused();

  // Mark paid adds the payment to the list, on the date it was made
  await entry(page, 'E2E Health', mobile)
    .getByRole('button', { name: 'Mark paid: E2E Health' })
    .click();
  const pay = page.getByRole('dialog', { name: 'Mark paid: E2E Health' });
  await pickDate(page, pay.getByLabel('Paid on'), day(-3));
  await pay.getByLabel('Amount with GST (₹)').fill('29000');
  await pay.getByRole('button', { name: 'Mark paid' }).click();
  const toast = page.getByRole('alert').filter({ hasText: 'Premium paid, next due' });
  await toast.getByRole('button', { name: 'Close' }).click();
  await expect(toast).toBeHidden();
  await open.click();
  await expect(list).toContainText('4 payments');
  await expect(
    list.getByRole('button', { name: `Edit payment of ${label(day(-3))}` }),
  ).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Back closes the list, not the page
  await page.goBack();
  await expect(list).toBeHidden();
  await expect(page).toHaveURL(/\/insurance$/);
});

test('Insurance: past premiums paid monthly first and yearly later', async ({ page }) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await adminInsert('insurance_policies', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      policy_type: 'term',
      insurer: 'E2E Term',
      cover_amount: 10000000,
      premium: 12000,
      premium_frequency: 'yearly',
      start_date: day(10, -4),
      next_due_date: day(10),
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/insurance');
  await page.getByRole('button', { name: 'Payments of E2E Term' }).click();
  const list = page.getByRole('dialog', { name: 'Payments: E2E Term' });
  const openPast = list.getByRole('button', { name: 'Add past premiums' });
  await openPast.click();

  // The first year was paid monthly
  const past = page.getByRole('dialog', { name: 'Add past premiums' });
  await chooseOption(past.getByRole('combobox', { name: 'Paid' }), 'Monthly');
  await expect(past).toContainText('Pick both dates');
  await expect(past.getByRole('button', { name: 'Add payments', exact: true })).toBeVisible();
  await past.getByLabel('Amount each time (₹)').fill('1100');
  await pickDate(page, past.getByLabel('To', { exact: true }), day(5, -3));
  await expect(past.getByLabel(`Amount paid for ${label(day(10, -4))} (₹)`)).toHaveValue('1100');
  await expectNoHorizontalScroll(page);
  await past.getByRole('button', { name: 'Add 12 payments' }).click();
  await expect(past).toBeHidden();
  await expect(list).toContainText('₹13,200');

  // The yearly premiums after it are still offered, at today's premium
  await expect(list).toContainText('3 past premiums are not recorded.');
  await openPast.click();
  await expect(past.getByLabel(`Amount paid for ${label(day(10, -3))} (₹)`)).toHaveValue('12000');
  const paidOn = past.getByLabel(`Payment date of the premium due ${label(day(10, -3))}`);
  await expect(paidOn).toHaveValue(label(day(10, -3)));
  await pickDate(page, paidOn, day(6, -3));
  await past.getByRole('button', { name: 'Add 3 payments' }).click();
  await expect(past).toBeHidden();
  await expect(
    list.getByRole('button', { name: `Edit payment of ${label(day(6, -3))}` }),
  ).toBeVisible();
  await expect(list).toContainText('₹49,200');
  await expect(list).toContainText('15 payments');
  await expect(list).toContainText('No past premiums are missing.');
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
  await page
    .getByRole('dialog', { name: 'Mark paid: E2E Health' })
    .getByRole('button', { name: 'Mark paid' })
    .click();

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
