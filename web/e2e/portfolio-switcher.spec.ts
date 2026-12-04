import {
  choosePortfolio,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  HOLDINGS_EMAIL,
  isMobile,
  seedPortfolios,
  signInWithMagicLink,
  test,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

test('portfolio switcher defaults to All and remembers the choice across reloads', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const longName = 'InternationalHouseholdPortfolio20262027';
  const names = mobile
    ? ['Me', 'Wife', 'Savings', 'Joint', 'Retirement', 'Education', longName]
    : ['Me', 'Wife'];
  await seedPortfolios(await ensureUser(HOLDINGS_EMAIL), names);
  if (mobile) await page.setViewportSize({ width: 360, height: 740 });
  await signInWithMagicLink(page, HOLDINGS_EMAIL);

  const trigger = page.getByRole('button', { name: /^Change portfolio:/ });
  const sheet = page.getByRole('dialog', { name: 'Choose portfolio' });
  const options = sheet.getByRole('group', { name: 'Portfolio', exact: true });
  const header = page.getByRole('banner');
  const select = header.getByRole('combobox', { name: 'Portfolio', exact: true });

  if (mobile) {
    await expect(trigger).toHaveText('All portfolios');
    await expect(select).toHaveCount(0);
    await trigger.press('Enter');
    await expect(options.getByRole('button')).toHaveText(['All', ...names]);
    await expect(options.getByRole('button', { name: 'All', exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const longOption = options.getByRole('button', { name: longName });
    await longOption.scrollIntoViewIfNeeded();
    const box = await longOption.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page);

    await expect(longOption).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  } else {
    await expect(select).toHaveText('All');
  }

  const name = mobile ? longName : 'Me';
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/rest/v1/settings') &&
      response.request().method() === 'POST',
  );
  await choosePortfolio(page, mobile, name);
  expect((await saved).ok()).toBe(true);
  if (mobile) await expect(trigger).toBeFocused();

  await page.reload();
  if (mobile) {
    await expect(trigger).toHaveText(name);
    await trigger.click();
    await expect(options.getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
    await choosePortfolio(page, mobile, 'All');
    await expect(trigger).toHaveText('All portfolios');
  } else {
    await expect(select).toHaveText(name);
    await choosePortfolio(page, mobile, 'All');
  }
});
