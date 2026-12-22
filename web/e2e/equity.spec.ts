import type { Locator } from '@playwright/test';
import { reportFilters } from './support/report-filters';
import {
  adminInsert,
  adminUpsert,
  chooseOption,
  designPx,
  animationsDone,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  expectRequiredLabels,
  HOLDINGS_EMAIL,
  pickDate,
  screenshot,
  seedPortfolios,
  useHoldingsSession,
  statCard,
  test,
} from './support/fixtures';

const award = 'Annual award for long-term employee retention and performance incentives 2024';

async function expectSelectFits(control: Locator) {
  await expect(control).toBeVisible();
  await animationsDone(control.page());
  const widths = await control.evaluate((label) => ({
    select: label.closest('p-select')!.getBoundingClientRect().width,
    column: label.closest('.field')!.getBoundingClientRect().width,
  }));
  expect(widths.select).toBeCloseTo(widths.column, 0);
  return widths.column;
}

test.use({ storageState: { cookies: [], origins: [] } });

test('RSU/ESOP records vesting, exercise and a multi-lot cashless sale', async ({ page }, info) => {
  test.setTimeout(60_000);
  const owner = await ensureUser(HOLDINGS_EMAIL);
  const portfolios = await seedPortfolios(owner, ['Me']);
  const row = { owner_id: owner, portfolio_id: portfolios['Me'] };
  const [{ id: company }] = await adminInsert('equity_securities', [
    {
      owner_id: owner,
      name: 'Example Devices',
      market: 'IN',
      symbol: 'EQMOVE',
      currency: 'INR',
    },
  ]);
  const grants = await adminInsert('equity_grants', [
    {
      ...row,
      security_id: company,
      kind: 'RSU',
      label: award,
      granted_on: '2024-01-01',
      quantity: 12,
      grant_price: null,
    },
    {
      ...row,
      security_id: company,
      kind: 'ESOP',
      label: 'Options plan',
      granted_on: '2024-01-01',
      quantity: 10,
      grant_price: 25,
    },
  ]);
  const options = grants.find((grant) => grant['label'] === 'Options plan')!['id'];
  await adminInsert('equity_events', [
    { ...row, grant_id: options, kind: 'vest', occurred_on: '2025-01-01', quantity: 10 },
  ]);

  await adminUpsert('stock_price_latest', [
    {
      market: 'IN',
      symbol: 'EQMOVE',
      close: 100,
      prev_close: 95,
      price_date: new Date().toISOString().slice(0, 10),
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/rsu-esop');
  await expect(page).toHaveURL(/rsu-esop$/);
  await expect(page.getByRole('heading', { name: 'RSU/ESOP', exact: true })).toBeVisible();
  const actions = page.getByRole('button', { name: 'Equity actions' });
  await actions.click();
  await expect(page.getByRole('button', { name: 'Add company', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Add grant', exact: true })).toBeVisible();
  await page.keyboard.press('Escape');

  const filters = reportFilters(page);
  await filters.select('Grant', award);
  const refreshedGrants = page.waitForResponse('**/rest/v1/equity_grants?*');
  const refresh = page.getByRole('button', { name: 'Refresh data' });
  await refresh.click();
  expect((await refreshedGrants).ok()).toBe(true);
  await expect(refresh).toHaveAttribute('aria-busy', 'false');
  await filters.selected('Grant', award);
  await filters.select('Grant type', 'ESOP');
  await filters.selected('Grant', 'All grants');
  await filters.select('Grant type', 'All types');
  await filters.selected('Grant', 'All grants');

  // The RSU has no tranche, and nothing has been withheld yet.
  const vestingNotice = page.getByRole('region', { name: 'No vesting dates added' });
  await expect(vestingNotice).toContainText('12 pending shares have no vesting date.');
  await vestingNotice.getByRole('button', { name: 'Add vesting date' }).click();
  const tranche = page.getByRole('dialog').filter({ hasText: 'tranche' });
  await expect(tranche).toBeVisible();
  await tranche.getByRole('button', { name: 'Cancel' }).click();
  await expect(tranche).toBeHidden();
  const quantities = page.getByLabel('Share and option quantities');
  await expect(quantities).toContainText('Options exercised');
  await filters.select('Grant type', 'RSU');
  await expect(quantities).not.toContainText('Options exercised');
  await filters.select('Grant type', 'All types');
  // The list redraws its rows; wait for it before focusing a button inside one.
  await expect(filters.trigger).toHaveAccessibleName('Filter');
  await expect(page.getByRole('button', { name: 'Edit Options plan', exact: true })).toBeVisible();
  await animationsDone(page);

  const editAward = page.getByRole('button', { name: `Edit ${award}`, exact: true });
  const editGrant = page.getByRole('dialog', { name: 'Edit grant' });
  await editAward.press('Enter');
  await expectRequiredLabels(editGrant, [
    'equity-portfolio',
    'equity-security',
    'equity-name',
    'equity-award',
    'equity-date',
    'equity-quantity',
  ]);
  await editGrant.getByRole('button', { name: 'Delete', exact: true }).click();
  const confirmation = editGrant.getByRole('group', { name: 'Confirm delete' });
  await expect(confirmation).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(editGrant).toBeHidden();
  await expect(editAward).toBeFocused();
  await editAward.press('Enter');
  await expect(editGrant.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(confirmation).toBeHidden();
  await editGrant.getByRole('button', { name: 'Cancel' }).click();
  await expect(editGrant).toBeHidden();

  const vestingTab = page.getByRole('tab', { name: 'Vesting', exact: true });
  await vestingTab.click();
  await actions.click();
  const addTranche = page.getByRole('button', { name: 'Add tranche' });
  const recordVesting = page.getByRole('button', { name: 'Record vesting' });
  await animationsDone(page);
  const [tabBox, trancheBox, vestingBox] = await Promise.all([
    vestingTab.boundingBox(),
    addTranche.boundingBox(),
    recordVesting.boundingBox(),
  ]);
  expect(tabBox).not.toBeNull();
  expect(trancheBox).not.toBeNull();
  expect(vestingBox).not.toBeNull();
  expect(trancheBox!.y).toBeGreaterThanOrEqual(tabBox!.y + tabBox!.height);
  // Layout rounds to 1/64px, so 35.2px can measure 35.19.
  const target = designPx(info, 44) - 0.05;
  expect(trancheBox!.height).toBeGreaterThanOrEqual(target);
  expect(vestingBox!.height).toBeGreaterThanOrEqual(target);
  expect(vestingBox!.y).toBeGreaterThanOrEqual(trancheBox!.y + trancheBox!.height);
  await recordVesting.click();
  const vest = page.getByRole('dialog', { name: 'Add vesting' });
  await chooseOption(vest.getByLabel('Grant', { exact: false }), /Annual award/);
  await expect(vest.getByLabel('FMV per share')).toBeVisible();
  await animationsDone(page);
  const controls = await vest.locator('p-select, input').evaluateAll((elements) =>
    elements.map((element) => {
      const { y, height } = element.getBoundingClientRect();
      return { id: element.id, y, height };
    }),
  );
  const heights = controls.map((control) => control.height);
  expect(
    Math.max(...heights) - Math.min(...heights),
    controls.map(({ id, height }) => `${id} is ${height}px`).join(', '),
  ).toBeLessThan(1);
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(target);
  if (info.project.name === 'desktop') {
    for (let i = 0; i + 1 < controls.length; i += 2) {
      expect(controls[i].y, `Top of controls in row ${i / 2 + 1}`).toBeCloseTo(controls[i + 1].y);
    }
  }
  await vest.getByLabel('Vested quantity').fill('10');
  await vest.getByLabel('FMV per share').fill('40');
  const withheld = vest.getByLabel('Shares withheld or sold for tax');
  const saveVesting = vest.getByRole('button', { name: 'Save' });
  await withheld.fill('11');
  await saveVesting.click();
  await expect(withheld).toHaveAccessibleDescription(
    'Shares withheld for tax cannot exceed the quantity before tax.',
  );
  await expect(withheld).toBeFocused();

  await vest.getByRole('button', { name: 'Cancel' }).click();
  await expect(vest).toBeHidden();
  await animationsDone(page);
  await actions.click();
  await recordVesting.click();
  await expect(vest.getByLabel('Vested quantity')).toHaveValue('');
  await animationsDone(page);
  await chooseOption(vest.getByLabel('Grant', { exact: false }), /Annual award/);
  await expect(withheld).not.toHaveAccessibleDescription(/cannot exceed/);
  await vest.getByLabel('Vested quantity').fill('10');
  await vest.getByLabel('FMV per share').fill('40');
  // Withheld shares follow the rate until they are typed over. The tax is always typed.
  await vest.getByLabel('Perquisite value in payroll').fill('400');
  await vest.getByLabel('Tax rate').fill('30');
  await expect(withheld).toHaveValue('3');
  await expect(vest.getByText('the shares withheld were worth ₹120.00')).toBeVisible();
  await expect(vest.getByLabel('Actual tax paid')).toHaveValue('');
  await vest.getByLabel('Actual tax paid').fill('118');
  await screenshot(page, 'vesting-payroll', info.project.name);
  await withheld.fill('2');
  await expect(vest.getByLabel('Actual tax paid')).toHaveValue('118');
  const allotment = vest.getByLabel('Allotment date');
  await pickDate(page, allotment, '2025-01-01');
  await saveVesting.click();
  await expect(allotment).toHaveAccessibleDescription(
    'Allotment date must be on or after the vesting date.',
  );

  await allotment.click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await saveVesting.click();
  await expect(vest).toBeHidden();
  await expect(statCard(page, 'Current value')).toContainText('₹800');

  await editAward.click();
  const editVest = page.getByRole('dialog', { name: 'Edit vesting' });
  const grant = editVest.getByLabel('Grant');
  await expectSelectFits(grant);
  await expect(grant).toHaveCSS('white-space', 'normal');
  await expect(editVest.getByLabel('Perquisite value in payroll')).toHaveValue('400');
  await expect(editVest.getByLabel('Tax rate')).toHaveValue('30');
  await expect(editVest.getByLabel('Actual tax paid')).toHaveValue('118');
  await screenshot(page, 'vesting-edit', info.project.name);
  await editVest.getByRole('button', { name: 'Cancel' }).click();
  await expect(editVest).toBeHidden();

  await page.getByRole('tab', { name: 'Exercises', exact: true }).click();
  await actions.click();
  await page.getByRole('button', { name: 'Record exercise' }).click();
  const exercise = page.getByRole('dialog', { name: 'Add exercise' });
  await chooseOption(exercise.getByLabel('Grant', { exact: false }), /Options plan/);
  await exercise.getByLabel('Exercised quantity').fill('5');
  await expect(exercise.getByLabel('Exercise price per share')).toHaveValue('25');
  await exercise.getByLabel('FMV per share').fill('50');
  await exercise.getByLabel('Allotment date', { exact: false }).click();
  await page.getByRole('button', { name: 'Today', exact: true }).click();
  await exercise.getByRole('button', { name: 'Save' }).click();
  await expect(exercise).toBeHidden();
  await expect(statCard(page, 'Current value')).toContainText('₹1,300');

  // Check toast dismissal and the lot menu with the real dialog and scroll timing.
  await page.evaluate(() => document.getElementById('e2e-short-motion')?.remove());
  await page.getByRole('tab', { name: 'Sales', exact: true }).click();
  await actions.click();
  await page.getByRole('button', { name: 'Record sale' }).click();
  const sale = page.getByRole('dialog', { name: 'Add sale' });
  await chooseOption(sale.getByLabel('Company'), 'Example Devices · IN:EQMOVE');
  await sale.getByLabel('Selling price per share').fill('200');
  await sale.getByLabel('Brokerage').fill('10');
  const first = sale.getByRole('group', { name: 'Lot 1' });
  await chooseOption(first.getByLabel('Acquisition lot'), /Annual award/);
  await first.getByLabel('Quantity sold').fill('9');
  await sale.getByRole('button', { name: 'Save' }).click();
  await expect(
    sale.getByText('The change conflicts with shares already sold from a lot.'),
  ).toBeVisible();
  await first.getByLabel('Quantity sold').fill('2');
  await expect(
    sale.getByText('The change conflicts with shares already sold from a lot.'),
  ).toBeHidden();
  await sale.getByRole('button', { name: 'Add lot', exact: true }).click();
  const second = sale.getByRole('group', { name: 'Lot 2' });
  await chooseOption(second.getByLabel('Acquisition lot'), /Options plan/);
  await second.getByLabel('Quantity sold').fill('3');
  await second.getByLabel('Exercise cost deducted').fill('125');
  await second.getByLabel('Tax deducted from payout').fill('50');
  await sale.getByLabel('INR credited to bank').fill('815');
  await sale.getByLabel('Bank credit date').click();
  const calendar = page.getByRole('dialog', { name: 'Choose Date' });
  await calendar.getByRole('button', { name: 'Today', exact: true }).click();
  await expect(calendar).toBeHidden();
  await expect(first.getByLabel('Quantity sold')).toHaveValue('2');
  await expect(second.getByLabel('Quantity sold')).toHaveValue('3');
  await sale.getByRole('button', { name: 'Save' }).click();
  await expect(sale).toBeHidden();
  const savedToast = page.getByRole('alert').filter({ hasText: 'Equity entry saved' }).last();
  await expect(savedToast).toBeVisible();
  await savedToast.getByRole('button', { name: 'Close' }).click();
  await expect(savedToast).toBeHidden();
  await expect(statCard(page, 'Current value')).toContainText('₹800');
  await expect(statCard(page, 'INR received in bank')).toContainText('₹815');
  await expect(statCard(page, 'Realized P&L')).toContainText('₹760');
  await page.getByRole('button', { name: 'Edit Example Devices', exact: true }).click();
  const editSale = page.getByRole('dialog', { name: 'Edit sale' });
  const lot = editSale.getByLabel('Acquisition lot').filter({ hasText: award });
  const lotWidth = await expectSelectFits(lot);
  await lot.click();
  const option = page.getByRole('option', { name: /Annual award/ });
  await expect(option).toBeVisible();
  await animationsDone(page);
  await expect(option).toBeInViewport({ ratio: 1 });
  const list = await page.getByRole('listbox').boundingBox();
  expect(list!.width).toBeLessThanOrEqual(lotWidth + 1);
  await screenshot(page, 'sale-lots', info.project.name);
  await page.keyboard.press('Escape');
  await editSale.getByRole('button', { name: 'Cancel' }).click();
  await expect(editSale).toBeHidden();
  await expectNoHorizontalScroll(page);
  if (info.project.name === 'mobile') {
    await page.setViewportSize({ width: 360, height: 844 });
    await expectNoHorizontalScroll(page);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await screenshot(page, 'rsu-esop', info.project.name);
  await page.goto('/overview');
  await expect(page.locator('.lead b')).toHaveText('+₹40');
  await expect(page.locator('.move').filter({ hasText: 'RSU/ESOP' })).toContainText('+₹40');
});
