import {
  animationsDone,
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
  await expect(trigger).toHaveText('All portfolios');
  await trigger.press('Enter');
  const viewport = page.viewportSize()!;
  const triggerBox = (await trigger.boundingBox())!;
  await expect
    .poll(
      async () => {
        const panel = await sheet.boundingBox();
        return (
          panel !== null &&
          panel.y >= triggerBox.y + triggerBox.height - 1 &&
          panel.y <= triggerBox.y + triggerBox.height + 24 &&
          panel.x < triggerBox.x + triggerBox.width &&
          panel.x + panel.width > triggerBox.x &&
          panel.x >= 0 &&
          panel.x + panel.width <= viewport.width + 1 &&
          panel.y + panel.height <= viewport.height + 1
        );
      },
      { message: 'the portfolio options open next to the trigger and fit on screen' },
    )
    .toBe(true);
  await expect(options.getByRole('button')).toHaveText(['All', ...names]);
  await expect(options.getByRole('button', { name: 'All', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/portfolio-picker-${testInfo.project.name}.png`,
  });
  if (mobile) {
    const longOption = options.getByRole('button', { name: longName });
    await longOption.scrollIntoViewIfNeeded();
    const box = await longOption.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalScroll(page);

    await expect(longOption).toBeInViewport();
  }
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();

  const name = mobile ? longName : 'Me';
  const saved = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname.endsWith('/rest/v1/settings') &&
      response.request().method() === 'POST',
  );
  await choosePortfolio(page, name);
  expect((await saved).ok()).toBe(true);
  await expect(trigger).toBeFocused();

  await page.reload();
  await expect(trigger).toHaveText(name);
  await trigger.click();
  await expect(options.getByRole('button', { name, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await expect(trigger).toBeFocused();
  await choosePortfolio(page, 'All');
});
