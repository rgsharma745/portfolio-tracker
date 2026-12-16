import { reportFilters } from './support/report-filters';
import {
  HOLDINGS_EMAIL,
  animationsDone,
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
        scheme_name: 'Sample Long-Term Diversified Equity Regular Purchase',
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'REDEMPTION',
        amount: -250,
        scheme_name: 'Sample Closed Fund',
        units: -5,
        balance: 0,
      },
      {
        portfolio_id: ids['Me'],
        transaction_type: 'PURCHASE',
        amount: 200,
        scheme_name: 'Sample Closed Fund',
        units: 5,
        balance: 5,
        transaction_date: '2023-11-01',
      },
      {
        portfolio_id: ids['Wife'],
        transaction_type: 'SWITCH_OUT',
        amount: -400,
        scheme_name: 'Sample Income',
        units: -4,
        balance: 0,
      },
      {
        portfolio_id: ids['Wife'],
        transaction_type: 'PURCHASE',
        amount: 500,
        scheme_name: 'Sample Income',
        units: 4,
        balance: 4,
        transaction_date: '2023-11-01',
      },
      {
        portfolio_id: ids['Wife'],
        transaction_type: 'PURCHASE_SIP',
        amount: null,
        scheme_name: 'Sample Income',
        units: 1,
        balance: 1,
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

  const periodTabs = page.getByRole('tablist', { name: 'SIP and redemption periods' });
  const monthlyTab = periodTabs.getByRole('tab', { selected: true });
  await expect(monthlyTab).toHaveText('Monthly');
  expect((await monthlyTab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const fySelect = page.getByRole('combobox', { name: 'Financial year' });
  const mobile = isMobile(testInfo);
  const filters = reportFilters(page, mobile);
  if (mobile) await filters.select('Year', 'FY 2024–25');
  else {
    await expect(fySelect).toBeVisible();
    await fySelect.click();
    await page.getByRole('option', { name: 'FY 2024–25' }).click();
  }
  const april = page.getByRole('button', { name: /^Apr 2024/ });
  await expect(april).toBeVisible();
  if (isMobile(testInfo)) {
    const footer = april.locator('.report-pl-footer');
    await expect(footer.locator('.report-pl-item')).toHaveText([
      /Redemption P&L\s*\+₹50/,
      /Switch-out P&L\s*-₹100/,
    ]);
    const proceeds = (await april.locator('.report-amounts').boundingBox())!;
    const profit = (await footer.boundingBox())!;
    expect(profit.y).toBeGreaterThanOrEqual(proceeds.y + proceeds.height);
  } else {
    await expect(
      page.getByRole('table', { name: 'SIP and redemption activity' }).getByRole('columnheader'),
    ).toHaveText([
      'Period',
      'SIP invested',
      'Redeemed',
      'Switched out',
      'Redemption P&L',
      'Switch-out P&L',
    ]);
  }
  await expect(page.getByText('1 transaction has no recorded amount.')).toBeVisible();
  await expect(page.getByText('Unmatched reversals may affect SIP totals.')).toBeVisible();
  const initialViewport = page.viewportSize()!;
  if (isMobile(testInfo)) {
    await page.setViewportSize({ width: 360, height: 640 });
    await april.tap();
  } else {
    await page.setViewportSize({ ...initialViewport, height: 640 });
    await april.press('Enter');
  }
  const details = page.getByRole('dialog', { name: /^Apr 2024/ });
  await expect(details.getByRole('heading', { name: 'Me' })).toBeVisible();
  await expect(details.getByRole('heading', { name: 'Wife' })).toBeVisible();
  const closeDetails = details.getByRole('button', { name: 'Close period breakdown' });
  await expect(closeDetails).toBeFocused();
  if (!isMobile(testInfo)) {
    await animationsDone(page);
    for (const name of [
      'SIP invested',
      'Redeemed',
      'Redemption P&L',
      'Switched out',
      'Switch-out P&L',
    ]) {
      const headers = details.getByRole('columnheader', { name, exact: true });
      await expect(headers).toHaveCount(2);
      const first = (await headers.first().boundingBox())!;
      const last = (await headers.last().boundingBox())!;
      expect(first.x + first.width).toBeCloseTo(last.x + last.width, 0);
    }
  }
  for (const amount of ['₹1,500', '₹1,000', '₹500', '₹250', '₹400']) {
    await expect(
      details.getByText(amount, { exact: true }).filter({ visible: true }).first(),
    ).toBeVisible();
  }
  await expect(details.getByText('Sample Closed Fund')).toBeVisible();
  await expect(
    details.getByText('+₹50', { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(
    details.getByText('-₹100', { exact: true }).filter({ visible: true }).first(),
  ).toBeVisible();
  await expect(
    details.getByText('Sample Long-Term Diversified Equity Regular Purchase'),
  ).toBeVisible();
  const dialogBody = details.getByRole('region', { name: 'Period breakdown details' });
  expect(
    await dialogBody.evaluate((area) => area.scrollWidth - area.clientWidth),
  ).toBeLessThanOrEqual(1);
  await expect(details.getByText('Sample Cancelled Purchase')).toBeVisible();
  await expect(details.getByText('₹600', { exact: true })).toHaveCount(0);
  await expect(details.getByText('Folio SAMPLE-123')).toHaveCount(5);
  await expectNoHorizontalScroll(page);
  const lastFolio = details.getByText('Sample Income', { exact: true });
  await expect(lastFolio).not.toBeInViewport();
  if (testInfo.project.name === 'iphone') {
    await dialogBody.focus();
    await page.keyboard.press('End');
  } else {
    await details.getByText('Sample Cancelled Purchase', { exact: true }).hover();
    await page.mouse.wheel(0, 1600);
  }
  await expect(lastFolio).toBeInViewport();
  await expect.poll(() => dialogBody.evaluate((area) => area.scrollTop)).toBeGreaterThan(0);
  await expect(closeDetails).toBeInViewport();
  const costs = details.getByLabel('Cost breakdown for Sample Closed Fund, folio SAMPLE-123');
  await costs.click();
  const openCosts = details.locator('details[open]');
  await expect(openCosts.getByText('Matched cost', { exact: true })).toBeVisible();
  await expect(openCosts.getByText('₹200', { exact: true })).toBeVisible();
  await closeDetails.click();
  await expect(details).toBeHidden();
  await page.setViewportSize(initialViewport);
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
          return scrollArea.evaluate((area, viewportHeight) => {
            const bounds = area.getBoundingClientRect();
            const table = area.querySelector('table')!.getBoundingClientRect();
            const bottom = Math.min(bounds.top + table.height, viewportHeight - 32);
            return Math.abs(bounds.bottom - bottom);
          }, height);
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
    await expect(scrollArea).toBeFocused();
    await expect(scrollArea).toHaveCSS('outline-style', 'solid');
    await expect(header).toBeInViewport();
    await expect(footer).toBeInViewport();
    expect(await page.evaluate(() => window.scrollY)).toBe(pageOffset);
    expect((await header.boundingBox())!.y).toBeCloseTo(headerTop, 0);
    expect((await footer.boundingBox())!.y).toBeCloseTo(footerTop, 0);
    await page.setViewportSize(viewport);
  }

  const yearType = page.getByRole('group', { name: 'Monthly year type' });
  if (mobile) await filters.select('Year type', 'Calendar year');
  else await yearType.getByRole('button', { name: 'Calendar year' }).click();
  const calendarSelect = page.getByRole('combobox', { name: 'Calendar year' });
  if (mobile) await filters.select('Year', '2024');
  else {
    await calendarSelect.click();
    await page.getByRole('option', { name: '2024', exact: true }).click();
  }
  await expect(page.getByRole('button', { name: /^Jan 2024/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Jan 2025/ })).toHaveCount(0);
  await expect(page.getByText('Calendar year total', { exact: true })).toBeVisible();
  if (mobile) await filters.select('Year type', 'Financial year');
  else await yearType.getByRole('button', { name: 'Financial year' }).click();
  if (mobile) await filters.selected('Year', 'FY 2024–25');
  else await expect(fySelect).toHaveText('FY 2024–25');
  await expect(page.getByRole('button', { name: /^Jan 2025/ })).toBeVisible();
  await expect(page.getByText('Financial year total', { exact: true })).toBeVisible();
  if (mobile) await filters.select('Year type', 'Calendar year');
  else await yearType.getByRole('button', { name: 'Calendar year' }).click();
  if (mobile) await filters.selected('Year', '2024');
  else await expect(calendarSelect).toHaveText('2024');
  await expectNoHorizontalScroll(page);

  await page.getByRole('tab', { name: 'Calendar year' }).click();
  await expect(page.getByRole('button', { name: /^2024/ })).toBeVisible();
  await page.getByRole('tab', { name: 'Financial year' }).click();
  const fy = page.getByRole('button', { name: /^FY 2024–25/ });
  if (!isMobile(testInfo)) {
    await expect(fy).toBeVisible();
    const scrollArea = page.getByRole('region', {
      name: 'SIP and redemption activity scroll area',
    });
    const lastRow = scrollArea.getByRole('row').last();
    const tableBox = (await scrollArea.boundingBox())!;
    const lastRowBox = (await lastRow.boundingBox())!;
    expect(tableBox.y + tableBox.height - lastRowBox.y - lastRowBox.height).toBeLessThanOrEqual(3);
  }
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
