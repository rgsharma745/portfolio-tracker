import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  LOCK_EMAIL,
  animationsDone,
  chooseOption,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  screenshot,
  seedPortfolios,
  signInWithMagicLink,
  test,
} from './support/fixtures';

// Its own user: forgetting the PIN signs out, which revokes the user's sessions.
test.use({ storageState: { cookies: [], origins: [] } });

const PIN = '123456';
const lockScreen = (page: Page) =>
  page.getByRole('dialog', { name: 'Portfolio Tracker is locked' });
const pinField = (page: Page) => lockScreen(page).getByLabel('Enter your PIN');

async function expectAccessible(page: Page): Promise<void> {
  await animationsDone(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(violations).toEqual([]);
}

async function signInAndTurnOn(page: Page): Promise<void> {
  await seedPortfolios(await ensureUser(LOCK_EMAIL), ['Me']);
  await signInWithMagicLink(page, LOCK_EMAIL);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Turn on app lock' }).click();
  const dialog = page.getByRole('dialog', { name: 'Turn on app lock' });
  // Typed key by key, with a correction, as a person would.
  const next = dialog.getByLabel('New PIN', { exact: true });
  await next.click();
  await page.keyboard.type('129');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('3456');
  await expect(next).toHaveValue(PIN);
  await dialog.getByLabel('Repeat new PIN').fill('654321');
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(dialog.getByText('The PINs do not match.')).toBeVisible();
  // Clicking a full field and typing starts it over.
  await dialog.getByLabel('Repeat new PIN').click();
  await page.keyboard.type(PIN);
  await dialog.getByRole('button', { name: 'Turn on' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Lock now' })).toBeVisible();
}

test('locks after the idle time, keeps unsaved input, and loads nothing while locked', async ({
  page,
}) => {
  await page.clock.install();
  await signInAndTurnOn(page);
  await chooseOption(page.getByRole('combobox', { name: 'Lock after' }), '2 minutes');
  await page.getByLabel('New portfolio name').fill('Unsaved');

  await page.clock.fastForward('01:00');
  await expect(lockScreen(page)).toBeHidden();
  await page.clock.fastForward('02:10');
  await expect(lockScreen(page)).toBeVisible();

  // Esc, even repeated, does not dismiss it.
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(lockScreen(page)).toBeVisible();

  await pinField(page).fill('000000');
  await expect(lockScreen(page).getByRole('alert')).toContainText('Wrong PIN. 4 tries left');
  await pinField(page).fill(PIN);
  await expect(lockScreen(page)).toBeHidden();
  await expect(page.getByLabel('New portfolio name')).toHaveValue('Unsaved');

  // Still locked after a reload, with no portfolio data requested behind it.
  await page.getByRole('button', { name: 'Lock now' }).click();
  await expect(lockScreen(page)).toBeVisible();
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/rest/v1/')) requests.push(request.url());
  });
  await page.reload();
  await expect(lockScreen(page)).toBeVisible();
  await expect(page.locator('app-shell')).toHaveCount(0);
  expect(requests).toEqual([]);
  // No Optimus UI text field has rendered yet, so its theme variables are not loaded.
  for (const box of await lockScreen(page).locator('.box').all()) {
    await expect(box).toHaveCSS('border-top-style', 'solid');
    await expect(box).toHaveCSS('border-top-width', '1px');
    await expect(box).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  await pinField(page).fill(PIN);
  await expect(page.getByRole('button', { name: 'Lock now' })).toBeVisible();
});

test('lock screen and settings are accessible in both themes', async ({ page }, testInfo) => {
  await signInAndTurnOn(page);
  for (const theme of ['Light', 'Dark']) {
    await page
      .getByRole('radio', { name: theme, exact: true })
      .or(page.getByRole('button', { name: theme, exact: true }))
      .first()
      .click();
    await expectNoHorizontalScroll(page);
    await screenshot(page, `app-lock-settings-${theme}`, testInfo.project.name);
    await page.getByRole('button', { name: 'Change PIN' }).click();
    const change = page.getByRole('dialog', { name: 'Change PIN' });
    await change.getByLabel('Current PIN').fill('12');
    await change.getByRole('button', { name: 'Change PIN' }).click();
    await expect(change.getByText('Enter 6 digits.').first()).toBeVisible();
    await expectAccessible(page);
    await page.screenshot({
      path: `test-results/screens/app-lock-change-${theme}-${testInfo.project.name}.png`,
    });
    await change.getByRole('button', { name: 'Cancel' }).click();
    await expect(change).toBeHidden();

    await page.getByRole('button', { name: 'Lock now' }).click();
    await expect(pinField(page)).toBeFocused();
    await expectAccessible(page);
    await page.keyboard.type('123');
    await expect(lockScreen(page).locator('.dot')).toHaveCount(3);
    await page.screenshot({
      path: `test-results/screens/app-lock-${theme}-${testInfo.project.name}.png`,
    });
    await pinField(page).fill(PIN);
    await expect(lockScreen(page)).toBeHidden();
  }
});

test('forgetting the PIN signs out, and the next sign-in has no lock', async ({ page }) => {
  await signInAndTurnOn(page);
  await page.getByRole('button', { name: 'Lock now' }).click();
  await lockScreen(page).getByRole('button', { name: 'Forgot PIN? Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(lockScreen(page)).toBeHidden();
  await signInWithMagicLink(page, LOCK_EMAIL);
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: 'Turn on app lock' })).toBeVisible();
});

test('unlocks with the device check (virtual authenticator)', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Virtual authenticators need the Chrome DevTools Protocol');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
  await signInAndTurnOn(page);
  await page.getByRole('button', { name: 'Use Face ID or fingerprint' }).click();
  await expect(page.getByRole('button', { name: 'Turn off Face ID or fingerprint' })).toBeVisible();

  await page.getByRole('button', { name: 'Lock now' }).click();
  const unlock = lockScreen(page).getByRole('button', { name: 'Unlock with Face ID' });
  await expect(unlock).toBeFocused();
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: false });
  await unlock.click();
  await expect(lockScreen(page).getByRole('alert')).toContainText('did not confirm it was you');
  await cdp.send('WebAuthn.setUserVerified', { authenticatorId, isUserVerified: true });
  await unlock.click();
  await expect(lockScreen(page)).toBeHidden();
});
