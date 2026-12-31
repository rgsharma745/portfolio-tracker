import {
  expect,
  test,
  OWNER_EMAIL,
  ensureUser,
  expectNoHorizontalScroll,
  requestSignInEmail,
  screenshot,
  setColorScheme,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

test.describe('login', () => {
  test('signed-out visitors only see the login page', async ({ page }) => {
    for (const path of ['/', '/overview', '/settings', '/cards']) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login$/);
    }
    await expect(page.getByRole('heading', { name: 'Portfolio Tracker' })).toBeVisible();
    await expect(page.getByRole('link', { name: /sign up|register/i })).toHaveCount(0);
    await expectNoHorizontalScroll(page);
  });

  test('fits a 360px screen with zoom-safe inputs', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto('/login');
    await expect(page.locator('html')).toHaveCSS('touch-action', 'manipulation');
    const email = page.getByLabel('Email');
    await expect(email).toHaveCSS('font-size', '16px');
    await email.click();
    await expect(email).toBeFocused();
    await expectNoHorizontalScroll(page);
    if (testInfo.project.name === 'iphone') {
      await page.setViewportSize({ width: 844, height: 390 });
      await expect(page.locator('html')).toHaveCSS('touch-action', 'manipulation');
      await expect(email).toHaveCSS('font-size', '16px');
      await expectNoHorizontalScroll(page);
    }
  });

  test('validates the email address', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('not-an-email');
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
  });

  test('says so when the link could not be sent', async ({ page }, testInfo) => {
    await page.route('**/auth/v1/otp**', (route) => route.abort());
    await page.goto('/login');
    await page.getByLabel('Email').fill('nobody-here@example.com');
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByRole('alert')).toHaveText(
      'Could not send the link. Try again in a minute.',
    );
    await expectNoHorizontalScroll(page);
    await screenshot(page, 'login-send-error', testInfo.project.name);
  });

  test('does not reveal whether an email is registered', async ({ page }) => {
    await page.goto('/login');
    await page.getByLabel('Email').fill('nobody-here@example.com');
    await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
    await expect(page.getByText('Check your email.')).toBeVisible();
  });

  test('signs in with the code from the email', async ({ page }, testInfo) => {
    await ensureUser(OWNER_EMAIL);
    const html = await requestSignInEmail(page, OWNER_EMAIL);
    const code = html.match(/<strong[^>]*>(\d{6,10})<\/strong>/)?.[1] ?? '';
    expect(code, 'code in the email').toMatch(/^\d{6,10}$/);

    const field = page.getByLabel('Or enter the code from the email');
    const boxes = page.locator('app-pin-input .box');
    await expect(boxes).toHaveCount(8);
    await expect(field).toHaveAttribute('autocomplete', 'one-time-code');
    await field.fill('01234');
    await field.press('Backspace');
    await expect(boxes).toHaveText(['0', '1', '2', '3', '', '', '', '']);
    for (const colorScheme of ['light', 'dark'] as const) {
      await setColorScheme(page, colorScheme);
      await screenshot(page, `login-digits-${colorScheme}`, testInfo.project.name);
    }
    await field.fill('000000');
    await page.getByRole('button', { name: 'Sign in with code' }).click();
    await expect(page.getByText('That code is wrong or has expired.')).toBeVisible();
    await screenshot(page, 'login-code', testInfo.project.name);

    await field.fill(code);
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Sign in with code' }).click();
    await expect(page).toHaveURL(/\/overview$/);
  });
});
