import {
  HOLDINGS_EMAIL,
  adminInsert,
  choosePortfolio,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  isMobile,
  seedPortfolios,
  signInWithMagicLink,
  test,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

test('reports SIPs, redemptions and switches by period, portfolio and folio', async ({
  page,
}, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await adminInsert(
    'mf_transactions',
    [
      {
        portfolio_id: ids['Me'],
        transaction_type: 'PURCHASE_SIP',
        amount: 1000,
        scheme_name: 'Sample Growth',
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'PURCHASE',
        amount: 500,
        scheme_name: 'Sample Regular Purchase',
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'REDEMPTION',
        amount: -250,
        scheme_name: 'Sample Closed Fund',
      },
      {
        portfolio_id: ids['Wife'],
        transaction_type: 'SWITCH_OUT',
        amount: -400,
        scheme_name: 'Sample Income',
      },
      {
        portfolio_id: ids['Wife'],
        transaction_type: 'PURCHASE_SIP',
        amount: null,
        scheme_name: 'Sample Income',
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'REVERSAL',
        amount: -1000,
        scheme_name: 'Sample Growth',
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'PURCHASE',
        amount: 600,
        scheme_name: 'Sample Cancelled Purchase',
        units: 3,
        nav: 200,
        balance: 8,
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'REVERSAL',
        amount: -600,
        scheme_name: 'Sample Cancelled Purchase',
        units: -3,
        nav: 200,
        balance: 5,
      },
    ].map((row, index) => ({
      owner_id: ownerId,
      source_key: String(index).repeat(64),
      folio: 'SAMPLE-123',
      transaction_date: '2024-04-01',
      description: row.transaction_type,
      ...row,
    })),
  );

  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  const isLedgerRequest = (url: URL) => url.pathname === '/rest/v1/mf_transactions';
  await page.route(isLedgerRequest, async (route) => {
    await expect(page.getByRole('status', { name: 'Loading' })).toBeVisible();
    await route.fulfill({ status: 400, json: { message: 'Fixture read error' } });
  });
  await page.goto('/sip-redemptions');
  await expect(page.getByText('Could not load SIP and redemption activity')).toBeVisible();
  await page.unroute(isLedgerRequest);
  await page.getByRole('button', { name: 'Try again' }).click();

  const fySelect = page.getByRole('combobox', { name: 'Financial year' });
  await expect(fySelect).toBeVisible();
  await fySelect.click();
  await page.getByRole('option', { name: 'FY 2024–25' }).click();
  const april = page.getByRole('button', { name: /^Apr 2024/ });
  await expect(april).toBeVisible();
  await expect(page.getByText('1 transaction has no recorded amount.')).toBeVisible();
  await expect(page.getByText('Unmatched reversals may affect SIP totals.')).toBeVisible();
  if (isMobile(testInfo)) {
    await page.setViewportSize({ width: 360, height: 844 });
    await april.tap();
  } else {
    await april.press('Enter');
  }
  const details = page.getByRole('dialog', { name: /^Apr 2024/ });
  await expect(details.getByRole('heading', { name: 'Me' })).toBeVisible();
  await expect(details.getByRole('heading', { name: 'Wife' })).toBeVisible();
  for (const amount of ['₹1,500', '₹1,000', '₹500', '₹250', '₹400']) {
    await expect(details.getByText(amount, { exact: true }).first()).toBeVisible();
  }
  await expect(details.getByText('Sample Closed Fund')).toBeVisible();
  await expect(details.getByText('Sample Cancelled Purchase')).toBeVisible();
  await expect(details.getByText('₹600', { exact: true })).toHaveCount(0);
  await expect(details.getByText('Folio SAMPLE-123')).toHaveCount(5);
  await expectNoHorizontalScroll(page);
  await details.getByRole('button', { name: 'Close period breakdown' }).click();
  await expect(details).toBeHidden();
  if (!isMobile(testInfo)) {
    await expect(april).toBeFocused();
    const scrollArea = page.getByRole('region', {
      name: 'SIP and redemption activity scroll area',
    });
    const viewport = page.viewportSize()!;
    for (const height of [900, 1080, 640]) {
      await page.setViewportSize({ ...viewport, height });
      await expect
        .poll(async () => {
          const box = await scrollArea.boundingBox();
          return box ? Math.abs(height - box.y - box.height - 32) : Infinity;
        })
        .toBeLessThanOrEqual(3);
    }

    const header = scrollArea.getByRole('columnheader', { name: 'Period' });
    const footer = scrollArea.getByText('Financial year total', { exact: true });
    const headerTop = (await header.boundingBox())!.y;
    const footerTop = (await footer.boundingBox())!.y;
    await scrollArea.focus();
    const pageOffset = await page.evaluate(() => window.scrollY);
    await page.keyboard.press('PageDown');
    await expect.poll(() => scrollArea.evaluate((area) => area.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(pageOffset);
    expect((await header.boundingBox())!.y).toBeCloseTo(headerTop, 0);
    expect((await footer.boundingBox())!.y).toBeCloseTo(footerTop, 0);
    await page.setViewportSize(viewport);
  }

  await page.getByRole('tab', { name: 'Calendar year' }).click();
  await expect(page.getByRole('button', { name: /^2024/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Financial year' }).click();
  const fy = page.getByRole('button', { name: /^FY 2024–25/ });
  await choosePortfolio(page, 'Wife');
  await fy.click();
  const fyDetails = page.getByRole('dialog', { name: /^FY 2024–25/ });
  await expect(fyDetails.getByText('Sample Income')).toBeVisible();
  await expect(fyDetails.getByText('Sample Growth')).toHaveCount(0);
  await expect(fyDetails.getByRole('heading', { name: 'Wife' })).toHaveCount(0);
  await expectNoHorizontalScroll(page);
});

test('shows an empty state when there is no imported activity', async ({ page }) => {
  await seedPortfolios(await ensureUser(HOLDINGS_EMAIL), ['Me', 'Wife']);
  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/sip-redemptions');
  await expect(page.getByText('No SIP or redemption activity')).toBeVisible();
});
