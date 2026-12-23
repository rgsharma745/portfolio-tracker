import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  adminInsert,
  animationsDone,
  ensureUser,
  expect,
  HOLDINGS_EMAIL,
  isMobile,
  screenshot,
  seedPortfolios,
  test,
  useHoldingsSession,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

async function openFunds(page: Page) {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await adminInsert('mf_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name: 'E2E Dialog Fund',
      units: 10,
      invested: 100,
    },
  ]);
  await useHoldingsSession(page);
  await page.goto('/overview');
  await page
    .getByRole('navigation', { name: 'Main' })
    .getByRole('link', { name: /^(Mutual funds|Funds)$/ })
    .filter({ visible: true })
    .click();
  await expect(page.getByText('E2E Dialog Fund').filter({ visible: true })).toBeVisible();
}

/** Presses Back once the open dialog's history entry is in place (a few ms after it shows). */
async function backFromDialog(page: Page) {
  await expect.poll(() => page.evaluate(() => Boolean(history.state?.ptOverlay))).toBe(true);
  await page.goBack();
}

async function addFund(page: Page) {
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await page.getByRole('button', { name: 'Add fund' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add fund' });
  await expect(dialog).toBeVisible();
  await animationsDone(page);
  return dialog;
}

test('a form with changes asks before it is discarded', async ({ page }, testInfo) => {
  await openFunds(page);
  let dialog = await addFund(page);

  // Nothing typed: Escape closes at once.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  dialog = await addFund(page);
  const units = dialog.getByLabel('Units');
  await units.fill('123');
  const question = dialog.getByRole('group', { name: 'Confirm discard' });
  const closings = [
    () => page.keyboard.press('Escape'),
    () => dialog.getByRole('button', { name: 'Close' }).click(),
    () => dialog.getByRole('button', { name: 'Cancel' }).click(),
    () => backFromDialog(page),
  ];
  for (const close of closings) {
    await close();
    await expect(question).toBeVisible();
    await expect(question.getByRole('button', { name: 'Keep editing' })).toBeFocused();
    await question.getByRole('button', { name: 'Keep editing' }).click();
    await expect(question).toBeHidden();
    await expect(units).toHaveValue('123');
  }
  await expect(page).toHaveURL(/\/mutual-funds$/);

  await page.keyboard.press('Escape');
  await expect(question).toBeVisible();
  await screenshot(page, 'dialog-discard', testInfo.project.name);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await animationsDone(page);
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(violations.map((violation) => violation.id)).toEqual([]);
  }
  await question.getByRole('button', { name: 'Discard' }).click();
  await expect(dialog).toBeHidden();
});

test('Back closes the open sheet or dialog before it leaves the page', async ({
  page,
}, testInfo) => {
  await openFunds(page);

  // Fund details
  await page
    .getByRole('button', { name: /E2E Dialog Fund/ })
    .filter({ visible: true })
    .first()
    .click();
  const details = page.getByRole('dialog', { name: 'E2E Dialog Fund' });
  await expect(details).toBeVisible();
  await backFromDialog(page);
  await expect(details).toBeHidden();
  await expect(page).toHaveURL(/\/mutual-funds$/);

  // Sort & Filter
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  const filters = page.getByRole('dialog', { name: 'Sort & Filter' });
  await expect(filters).toBeVisible();
  await backFromDialog(page);
  await expect(filters).toBeHidden();
  await expect(page).toHaveURL(/\/mutual-funds$/);

  if (isMobile(testInfo)) {
    const more = page.locator('nav.bottom-nav').getByRole('button', { name: 'More' });
    const sheet = page.getByRole('dialog', { name: 'More' });
    await more.click();
    await expect(sheet).toBeVisible();
    await backFromDialog(page);
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/\/mutual-funds$/);

    // A page opened from the sheet returns in one step, without reopening it.
    await more.click();
    await sheet.getByRole('link', { name: 'Savings' }).click();
    await expect(page).toHaveURL(/\/savings$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/mutual-funds$/);
    await expect(sheet).toBeHidden();
  }

  // Closed with its own button: Back leaves the page in one step.
  const dialog = await addFund(page);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/overview$/);
});
