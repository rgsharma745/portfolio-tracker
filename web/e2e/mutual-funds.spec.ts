import { reportFilters } from './support/report-filters';
import {
  expect,
  expectRequiredLabels,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  adminUpsert,
  animationsDone,
  ensureUser,
  choosePortfolio,
  expectNoHorizontalScroll,
  previewScreenshots,
  screenshot,
  seedPortfolios,
  useHoldingsSession,
  statCard,
  isMobile,
  designPx,
  chooseOption,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test('mutual funds: totals, badges, add, edit and delete', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await adminUpsert('mf_nav_latest', [
    { scheme_code: 'e2e-mf-1', nav: 50, nav_date: daysAgo(1), prev_nav: 49 },
    { scheme_code: 'e2e-mf-2', nav: 20, nav_date: daysAgo(10), prev_nav: 21 },
  ]);
  const insertedHoldings = await adminInsert('mf_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name: 'E2E Growth Fund',
      scheme_code: 'e2e-mf-1',
      folio: 'e2e-folio-1',
      units: 100,
      invested: 4000,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      scheme_name: 'E2E Stale Fund Long-Term Diversified Equity Growth Direct Plan',
      scheme_code: 'e2e-mf-2',
      units: 50,
      invested: 1200,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name: 'E2E Closed Fund',
      folio: 'e2e-closed-folio',
      units: 0,
      invested: 0,
    },
  ]);
  await adminInsert('mf_xirr', [
    {
      owner_id: ownerId,
      scope: 'all',
      xirr: 0.22,
      live_xirr: 0.25,
      as_of: daysAgo(0),
    },
    {
      owner_id: ownerId,
      scope: 'portfolio',
      portfolio_id: ids['Me'],
      xirr: 0.22,
      live_xirr: 0.25,
      as_of: daysAgo(0),
    },
    {
      owner_id: ownerId,
      scope: 'position',
      portfolio_id: ids['Me'],
      holding_id: insertedHoldings[0]['id'],
      xirr: 0.25,
      as_of: daysAgo(0),
    },
    {
      owner_id: ownerId,
      scope: 'position',
      portfolio_id: ids['Me'],
      holding_id: insertedHoldings[2]['id'],
      xirr: 0.1,
      as_of: daysAgo(0),
    },
  ]);
  await adminInsert('mf_transactions', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      source_key: 'a'.repeat(64),
      scheme_code: 'e2e-mf-1',
      scheme_name: 'E2E Growth Fund',
      folio: 'e2e-folio-1',
      transaction_date: daysAgo(365),
      transaction_type: 'PURCHASE',
      description: 'Purchase',
      amount: 4000,
      units: 100,
      nav: 40,
      balance: 100,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      source_key: 'b'.repeat(64),
      scheme_name: 'E2E Closed Fund',
      folio: 'e2e-closed-folio',
      transaction_date: daysAgo(365),
      transaction_type: 'PURCHASE',
      description: 'Purchase',
      amount: 1000,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      source_key: 'c'.repeat(64),
      scheme_name: 'E2E Closed Fund',
      folio: 'e2e-closed-folio',
      transaction_date: daysAgo(0),
      transaction_type: 'REDEMPTION',
      description: 'Redemption',
      amount: -1100,
    },
  ]);

  await useHoldingsSession(page);
  await page.goto('/mutual-funds');

  // Totals over both portfolios: 5,000 + 1,000 = 6,000 value; 5,200 invested.
  const stat = (label: string) => statCard(page, label);
  await expect(stat('Current value')).toContainText('₹6,000');
  await expect(stat('Invested')).toContainText('₹5,200');
  await expect(stat('Total P&L')).toContainText('+₹800');
  await expect(stat('1 Day Change')).toContainText('+₹50');
  await expect(stat('1 Day Change')).toContainText('+0.84%');
  await expect(stat('Live XIRR')).toContainText('+25.00%');
  await expect(stat('XIRR')).toContainText('+22.00%');

  const list = mobile
    ? page.getByRole('list', { name: 'Mutual fund holdings' })
    : page.getByRole('table', { name: 'Mutual fund holdings' });
  await expect(list).toContainText('E2E Growth Fund');
  await expect(list).not.toContainText('E2E Closed Fund');
  const longFund = list
    .getByRole(mobile ? 'listitem' : 'row')
    .filter({ hasText: 'E2E Stale Fund Long-Term Diversified Equity' });
  const longFundValue = longFund.getByText('₹1,000', { exact: true });
  // Only gains and losses are coloured, not what the holding is worth.
  await expect(longFundValue).not.toHaveClass(/app-(up|down)/);
  if (mobile) {
    await expect(longFund.getByText('-₹50 (-4.76%)', { exact: true })).toBeVisible();
  } else {
    await expect(longFund.getByRole('cell', { name: '-₹50', exact: true })).toBeVisible();
    await expect(longFund.getByRole('cell', { name: '-4.76%', exact: true })).toBeVisible();
    // The plan and the NAV date sit on small second lines, so every column fits.
    await expect(
      list.getByRole('button', {
        name: 'E2E Stale Fund Long-Term Diversified Equity Growth Direct Plan',
        exact: true,
      }),
    ).toHaveText('E2E Stale Fund Long-Term Diversified Equity');
    await expect(list.getByText('Direct · Growth', { exact: true })).toBeVisible();
    await expect(list.getByRole('columnheader', { name: 'NAV date' })).toHaveCount(0);
    const area = page.getByRole('region', { name: 'Mutual fund holdings scroll area' });
    expect(await area.evaluate((a) => a.scrollWidth - a.clientWidth)).toBe(0);
    const box = (await area.boundingBox())!;
    const panel = (await page
      .getByRole('region', { name: 'Holdings', exact: true })
      .boundingBox())!;
    const totals = (await list.locator('tfoot').boundingBox())!;
    expect(box.y + box.height - totals.y - totals.height).toBeLessThanOrEqual(3);
    // The border belongs to the tab card around the panel.
    expect(panel.y + panel.height - box.y - box.height).toBeCloseTo(designPx(testInfo, 16), 0);
    await expect(list.locator('tfoot').getByRole('cell', { name: '₹6,000' })).toBeVisible();
  }
  if (!mobile) {
    await expect(list.getByRole('columnheader', { name: 'Invested' })).toBeVisible();
    await expect(longFund.getByRole('cell', { name: '₹1,200', exact: true })).toBeVisible();
  }
  if (mobile) {
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ ...viewport, width: 360 });
    await expect(longFundValue).toHaveCSS('white-space', 'nowrap');
    await expect(longFundValue).toBeVisible();
    await expect(longFund.locator('.day-change .app-num')).toHaveCSS('white-space', 'nowrap');
    const portfolioTag = longFund.locator('.card-heading').getByText('Wife', { exact: true });
    await expect(portfolioTag).toBeVisible();
    expect((await portfolioTag.boundingBox())!.height).toBeLessThan(24);
    await longFund.screenshot({
      path: `test-results/screens/mf-card-360-${testInfo.project.name}.png`,
    });
    await expectNoHorizontalScroll(page);
    await page.setViewportSize(viewport);
  }
  if (mobile) {
    await expect(
      longFund.locator('.card-heading').getByText('Wife', { exact: true }),
    ).toBeVisible();
    await expect(longFund.locator('.meta-right')).toContainText('NAV ₹20.00');
    await expect(list.locator('.meta-right').filter({ hasText: 'XIRR' })).toHaveCSS(
      'text-align',
      'end',
    );
  } else {
    const portfolioColumn = list.getByRole('columnheader', { name: 'Portfolio', exact: true });
    await expect(portfolioColumn).toBeVisible();
    await choosePortfolio(page, 'Me');
    await expect(portfolioColumn).toHaveCount(0);
    await choosePortfolio(page, 'All');
    await expect(portfolioColumn).toBeVisible();
  }
  await previewScreenshots(page, 'mutual-funds', testInfo.project.name);
  const filters = reportFilters(page);
  if (mobile) {
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ ...viewport, width: 360 });
    await filters.open('Positions');
    await filters.sheet.getByRole('radio', { name: 'Include closed positions' }).check();
    await filters.sheet.getByRole('button', { name: 'Sort By' }).click();
    await filters.sheet.getByRole('radio', { name: 'XIRR' }).check();
    await expectNoHorizontalScroll(page);
    const bottomGap = await filters.sheet.evaluate(
      (el) => window.innerHeight - el.getBoundingClientRect().bottom,
    );
    expect(Math.abs(bottomGap)).toBeLessThanOrEqual(1);
    await filters.sheet.screenshot({
      path: 'test-results/screens/sort-sheet-' + testInfo.project.name + '.png',
    });
    const chips = filters.sheet.getByRole('group', { name: 'Selected sort and filters' });
    await expect(chips.getByRole('button')).toHaveText(['XIRR', 'Include closed positions']);
    await expect(
      filters.sheet
        .getByRole('button', { name: 'Descending', exact: true })
        .locator('.pi-arrow-down'),
    ).toBeVisible();
    await chips.getByRole('button', { name: 'Remove sort XIRR' }).click();
    await expect(filters.sheet.getByRole('radio', { name: 'Value', exact: true })).toBeChecked();
    await expect(chips.getByRole('button')).toHaveText(['Include closed positions']);
    await filters.sheet.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(list).not.toContainText('E2E Closed Fund');
    await expect(page.getByRole('button', { name: 'Sort by Value, descending' })).toBeVisible();
    await page.setViewportSize(viewport);
  }
  await filters.select('Positions', 'Include closed positions');
  await expect(list).toContainText('E2E Closed Fund');
  await expect(list.getByText('Closed', { exact: true })).toHaveCount(0);
  await expect(stat('XIRR')).toContainText('+22.00%');
  await filters.sort('XIRR', 'Descending');
  await filters.open('Positions');
  await expect(filters.sheet.getByRole('button', { name: 'Remove sort XIRR' })).toBeVisible();
  await expect(
    filters.sheet.getByRole('button', { name: /Remove Positions filter/ }),
  ).toBeVisible();
  await filters.apply();
  const fundRows = mobile ? list.getByRole('listitem') : list.locator('tbody tr');
  await expect(fundRows.nth(0)).toContainText('E2E Growth Fund');
  const xirrHeader = list.getByRole('columnheader', { name: 'XIRR', exact: true });
  if (mobile) {
    await filters.sort('XIRR', 'Ascending');
  } else {
    await xirrHeader.getByRole('button', { name: 'XIRR', exact: true }).click();
    await expect(xirrHeader).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.getByRole('button', { name: 'Sort by XIRR, ascending' })).toBeVisible();
  }
  await expect(fundRows.nth(0)).toContainText('E2E Closed Fund');
  await expect(fundRows.nth(1)).toContainText('E2E Growth Fund');
  await expect(fundRows.nth(2)).toContainText('E2E Stale Fund');
  await list.getByText('E2E Closed Fund', { exact: true }).click();
  const closedDialog = page.getByRole('dialog', { name: 'E2E Closed Fund' });
  await expect(closedDialog).toContainText(/Total invested\s*₹1,000/);
  await expect(closedDialog).toContainText(/Total redeemed\s*₹1,100/);
  await expect(closedDialog).toContainText(/Redemption.*Sell/s);
  await closedDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await filters.select('Positions', 'Open positions');
  await expect(list).not.toContainText('E2E Closed Fund');
  await expect(list).toContainText('E2E Growth Fund');
  await expect(
    longFund.getByRole('button', { name: /Quote warning: NAV from.*older than 4 days/ }),
  ).toBeVisible();
  await expect(list).toContainText('Wife');
  await expect(list).not.toContainText('e2e-folio-1');
  if (mobile) {
    await expect(list.getByText('XIRR +25.00%', { exact: true })).toHaveCount(1);
  } else {
    await expect(list.getByRole('columnheader', { name: 'XIRR', exact: true })).toBeVisible();
    await expect(list.getByRole('cell', { name: '+25.00%', exact: true })).toHaveCount(2);
  }
  if (mobile) {
    await list.getByText('E2E Growth Fund').first().click();
  } else {
    await list.getByRole('button', { name: 'E2E Growth Fund', exact: true }).press('Space');
  }
  const transactionDialog = page.getByRole('dialog', { name: 'E2E Growth Fund' });
  await expect(transactionDialog).toBeVisible();
  await expect(transactionDialog).toContainText('Folio');
  await expect(transactionDialog).toContainText('Folio XIRR');
  await expect(transactionDialog).toContainText('Absolute P&L');
  for (const label of ['Folio XIRR', 'Absolute P&L']) {
    await expect(
      transactionDialog.getByText(label, { exact: true }).locator('xpath=following-sibling::span'),
    ).toHaveCSS('font-variant-numeric', 'tabular-nums');
  }
  const ledger = transactionDialog
    .getByRole('list', { name: 'Mutual fund transactions' })
    .or(transactionDialog.getByRole('table', { name: 'Mutual fund transactions' }));
  await expect(ledger).toContainText(/Purchase.*Buy|Buy.*Purchase/s);
  await expect(ledger).toContainText('₹40.00');
  await expect(
    transactionDialog.getByRole('navigation', { name: 'Transaction pages' }),
  ).toHaveCount(0);
  await transactionDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expectNoHorizontalScroll(page);

  // Search and the losers filter
  const search = page.getByLabel('Search funds');
  if (mobile) await expect(search).toHaveCSS('font-size', '16px');
  await search.fill('stale');
  await expect(list).not.toContainText('E2E Growth Fund');
  await search.fill('');
  await filters.select('Returns', 'Losers');
  await expect(list).not.toContainText('E2E Growth Fund');
  await filters.select('Returns', 'All');

  const actions = page.getByRole('button', { name: 'Holdings actions' });
  const panel = page.getByRole('dialog', { name: 'Holdings actions' });
  await expect(page.getByRole('button', { name: 'Add fund' })).toBeHidden();
  await actions.click();
  await expect(panel.getByRole('button')).toHaveText([
    'Add fund',
    'Export CSV',
    ...(isMobile(testInfo) ? ['Show compact rows'] : []),
  ]);
  if (isMobile(testInfo)) {
    // Compact rows keep the name, value, P&L % and today, and the choice survives a reload
    const card = list.locator('app-holding-card').first();
    const detailed = (await card.boundingBox())!.height;
    await panel.getByRole('button', { name: 'Show compact rows' }).click();
    await expect(card).not.toContainText('Invested');
    await expect(card).toContainText('P&L');
    await expect(card).toContainText('1 Day');
    expect((await card.boundingBox())!.height).toBeLessThan(detailed / 2);
    await expectNoHorizontalScroll(page);
    await page.reload();
    await expect(card).toBeVisible();
    await expect(card).not.toContainText('Invested');
    await actions.click();
    await panel.getByRole('button', { name: 'Show detailed cards' }).click();
    await expect(card).toContainText('Invested');
    await actions.click();
  }
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(actions).toBeFocused();
  await actions.click();
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^mutual-funds-.*\.csv$/);
  await expect(panel).toBeHidden();
  await actions.click();
  // Add: validation first, then a valid fund
  await page.getByRole('button', { name: 'Add fund' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add fund' });
  await expectRequiredLabels(dialog, ['mf-portfolio', 'mf-name', 'mf-units', 'mf-invested']);
  await expect(dialog.getByRole('combobox', { name: 'Portfolio' })).toBeEnabled();
  const fundName = dialog.getByLabel('Fund name');
  if (mobile) await expect(fundName).toHaveCSS('font-size', '16px');
  await fundName.fill('E2E New Fund');
  await dialog.getByLabel('Units').fill('-5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const unitsField = dialog.getByLabel('Units');
  await expect(unitsField).toHaveAttribute('aria-invalid', 'true');
  await animationsDone(page);
  await expect(unitsField).toBeFocused();
  await expect(unitsField).toHaveAccessibleDescription('Must be zero or more.');
  await expect(dialog.getByText('Enter the amount invested.')).toBeVisible();
  if (mobile) await screenshot(page, 'mutual-funds-dialog', testInfo.project.name);
  await dialog.getByLabel('Folio (optional)').fill(' 123 / 45 ');
  await dialog.getByLabel('Units').fill('10');
  await dialog.getByLabel('Invested (₹)').fill('1,000');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toBeHidden();
  await expect(list).toContainText('E2E New Fund');
  await expect(
    list.getByRole('button', { name: 'Quote warning: No NAV available.' }),
  ).toBeVisible();
  await expect(page.getByText(/1 fund has no NAV yet/)).toBeVisible();

  // Edit, then delete with confirmation
  if (mobile) {
    await list.getByRole('button', { name: /E2E New Fund/ }).click();
    await page
      .getByRole('dialog', { name: 'E2E New Fund' })
      .getByRole('button', { name: 'Edit fund' })
      .click();
  } else {
    await page.getByRole('button', { name: 'Edit E2E New Fund' }).click();
  }
  const edit = page.getByRole('dialog', { name: 'Edit fund' });
  await expect(edit).toBeVisible();
  await animationsDone(page);
  await expect(edit.getByRole('combobox', { name: 'Portfolio' })).toBeDisabled();
  await expect(edit.getByLabel('Fund name')).toBeFocused();
  await expect(edit.getByLabel('Units')).toHaveValue('10');
  await expect(edit.getByLabel('Folio (optional)')).toHaveValue('123/45');
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(edit).toBeHidden();
  await expect(list).not.toContainText('E2E New Fund');
});

test('mutual funds: page through a long transaction history', async ({ page }, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  const names = {
    long: 'E2E Sample Flexi Cap Fund Direct Plan Growth',
    short: 'E2E Sample Index Fund',
  };
  await adminInsert(
    'mf_holdings',
    Object.values(names).map((scheme_name) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name,
      folio: 'E2EPAGES/0',
      units: 100,
      invested: 100_000,
    })),
  );
  const row = (scheme_name: string, n: number, type: string, amount: number) => ({
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    source_key: `${scheme_name === names.long ? 'a' : 'b'}${n}`.padEnd(64, 'x'),
    scheme_name,
    folio: 'E2EPAGES/0',
    transaction_date: daysAgo(n * 30),
    transaction_type: type,
    description: type,
    amount,
    units: type === 'STAMP_DUTY_TAX' ? null : 123.4567,
    nav: type === 'STAMP_DUTY_TAX' ? null : 81.0012,
  });
  // Amounts 1,001 to 1,024 identify the rows; the newest is 1,001.
  await adminInsert('mf_transactions', [
    ...Array.from({ length: 24 }, (_, i) =>
      row(names.long, i + 1, i % 6 === 5 ? 'STAMP_DUTY_TAX' : 'PURCHASE_SIP', 1001 + i),
    ),
    ...Array.from({ length: 12 }, (_, i) => row(names.short, i + 1, 'PURCHASE', 2001 + i)),
  ]);

  await useHoldingsSession(page);
  await page.goto('/mutual-funds');
  const holdings = page
    .getByRole('list', { name: 'Mutual fund holdings' })
    .or(page.getByRole('table', { name: 'Mutual fund holdings' }));
  const open = (name: string) =>
    holdings.getByText(name.replace(' Direct Plan Growth', '')).click();
  await open(names.long);
  const dialog = page.getByRole('dialog', { name: names.long });
  const pager = dialog.getByRole('navigation', { name: 'Transaction pages' });
  const next = pager.getByRole('button', { name: 'Next Page' });
  const previous = pager.getByRole('button', { name: 'Previous Page' });
  await expect(pager).toContainText('1–10 of 24');
  await expect(pager).toBeInViewport({ ratio: 1 });
  await expect(previous).toBeDisabled();
  await expect(dialog).toContainText('SIP purchase');
  await expect(dialog).toContainText('Stamp duty');
  await expect(dialog.getByText('₹1,001', { exact: true })).toBeVisible();
  await expect(dialog.getByText('₹1,011', { exact: true })).toHaveCount(0);
  // The dialog scales up as it opens, so sizes are only right once it has settled.
  await animationsDone(page);
  if (mobile) {
    const box = (await next.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
  }
  await page.screenshot({
    path: `test-results/screens/mf-transactions-${testInfo.project.name}.png`,
  });

  // Each page starts at its first row, even after scrolling down the previous one.
  await dialog.getByText('₹1,010', { exact: true }).scrollIntoViewIfNeeded();
  await next.click();
  await expect(pager).toContainText('11–20 of 24');
  await expect(dialog.getByText('₹1,011', { exact: true })).toBeInViewport();
  await expect(dialog.getByText('₹1,001', { exact: true })).toHaveCount(0);
  const before = (await pager.boundingBox())!;
  await pager.getByRole('button', { name: 'Last Page' }).click();
  await expect(pager).toContainText('21–24 of 24');
  await expect(next).toBeDisabled();
  await expect(dialog.getByText('₹1,024', { exact: true })).toBeVisible();
  // The short last page does not move the pager.
  expect(Math.abs((await pager.boundingBox())!.y - before.y)).toBeLessThanOrEqual(1);
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(dialog).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/mf-transactions-last-${testInfo.project.name}.png`,
  });
  await expectNoHorizontalScroll(page);

  // Another fund starts on its own first page.
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await open(names.short);
  await expect(
    page
      .getByRole('dialog', { name: names.short })
      .getByRole('navigation', { name: 'Transaction pages' }),
  ).toContainText('1–10 of 12');
});

test('mutual funds: long- and short-term units and P&L', async ({ page }, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  const funds = [
    {
      code: 'e2e-term-equity',
      name: 'E2E Sample Emerging Leaders Flexi Cap Fund Direct Plan Growth',
      category: 'Equity Scheme - Flexi Cap Fund',
    },
    { code: 'e2e-term-debt', name: 'E2E Sample Gilt Fund', category: 'Debt Scheme - Gilt Fund' },
    {
      code: 'e2e-term-unclear',
      name: 'E2E Sample Advantage Fund',
      category: 'Hybrid Scheme - Dynamic Asset Allocation or Balanced Advantage',
    },
  ];
  const folio = '91012345678901/00';
  await adminUpsert(
    'mf_nav_latest',
    funds.map(({ code, category }) => ({
      scheme_code: code,
      category,
      nav: 250,
      nav_date: daysAgo(1),
      prev_nav: 249,
    })),
  );
  // 10,000 units bought 500 days ago less 2,000 sold, and 1,500.5 bought 40 days ago.
  await adminInsert(
    'mf_holdings',
    funds.map(({ code, name }) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name: name,
      scheme_code: code,
      folio,
      units: 9500.5,
      invested: 1_200_130,
    })),
  );
  const trades = [
    { days: 500, type: 'PURCHASE', units: 10_000, amount: 999_950, duty: 50, balance: 10_000 },
    { days: 100, type: 'REDEMPTION', units: -2000, amount: -400_000, duty: null, balance: 8000 },
    {
      days: 40,
      type: 'PURCHASE_SIP',
      units: 1500.5,
      amount: 400_109.99,
      duty: 20.01,
      balance: 9500.5,
    },
  ];
  await adminInsert(
    'mf_transactions',
    funds.flatMap(({ code, name }) =>
      trades.map(({ days, type, units, amount, duty, balance }) => ({
        owner_id: ownerId,
        portfolio_id: ids['Me'],
        source_key: `${code}-${days}`.padEnd(64, 'x'),
        scheme_code: code,
        scheme_name: name,
        folio,
        transaction_date: daysAgo(days),
        transaction_type: type,
        description: type,
        amount,
        stamp_duty: duty,
        units,
        nav: Math.abs(amount / units),
        balance,
      })),
    ),
  );

  await useHoldingsSession(page);
  await page.goto('/mutual-funds');
  const holdings = page
    .getByRole('list', { name: 'Mutual fund holdings' })
    .or(page.getByRole('table', { name: 'Mutual fund holdings' }));
  const open = async (name: string) => {
    await holdings.getByText(name.replace(' Direct Plan Growth', '')).click();
    return page.getByRole('dialog', { name });
  };
  const figure = (dialog: ReturnType<typeof page.getByRole>, label: string) =>
    dialog.getByText(label, { exact: true }).locator('xpath=following-sibling::*[1]');

  // Equity: 8,000 × 250 − 8,00,000 and 1,500.5 × 250 − 4,00,130, which add up to the total.
  let dialog = await open(funds[0].name);
  await expect(figure(dialog, 'Absolute P&L')).toHaveText('+₹11,74,995');
  await expect(figure(dialog, 'Long Term Units')).toHaveText('8,000');
  await expect(figure(dialog, 'Long Term Profit/Loss')).toHaveText('+₹12,00,000');
  await expect(figure(dialog, 'Short Term Units')).toHaveText('1,500.5');
  await expect(figure(dialog, 'Short Term Profit/Loss')).toHaveText('-₹25,005');
  await expect(figure(dialog, 'Est. LTCG Tax')).toHaveText('₹1,50,000');
  await expect(figure(dialog, 'Est. STCG Tax')).toHaveText('₹0');
  await expect(dialog.getByText(/not split|do not add up/)).toHaveCount(0);
  // The list shows what was paid: the CAMS amount and its stamp duty.
  await expect(dialog).toContainText('₹10,00,000');
  await expect(dialog).toContainText('₹4,00,130');
  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    if (theme === 'dark') {
      await expect(dialog).not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
    }
    await animationsDone(page);
    await page.screenshot({
      path: `test-results/screens/mf-terms-${theme}-${testInfo.project.name}.png`,
    });
  }
  if (isMobile(testInfo)) {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 360, height: size.height });
    await expectNoHorizontalScroll(page);
    await animationsDone(page);
    await page.screenshot({
      path: `test-results/screens/mf-terms-360-${testInfo.project.name}.png`,
    });
    await page.setViewportSize(size);
  }
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Debt bought after March 2023 stays short term.
  dialog = await open(funds[1].name);
  await expect(figure(dialog, 'Long Term Units')).toHaveText('0');
  await expect(figure(dialog, 'Short Term Units')).toHaveText('9,500.5');
  await expect(figure(dialog, 'Short Term Profit/Loss')).toHaveText('+₹11,74,995');
  await expect(figure(dialog, 'Est. STCG Tax')).toHaveText('Slab rate');
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/mf-terms-debt-${testInfo.project.name}.png`,
  });
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();

  // A fund that may be equity or debt: only the recent units are certain.
  dialog = await open(funds[2].name);
  await expect(figure(dialog, 'Short Term Units')).toHaveText('1,500.5');
  await expect(dialog).toContainText('8,000 units are not split');
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/mf-terms-unclear-${testInfo.project.name}.png`,
  });

  // The debt fund's tax becomes an amount once its portfolio has a slab: 20% of 11,74,995.
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Edit Me' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit portfolio' });
  await chooseOption(edit.getByRole('combobox', { name: 'Income tax slab' }), '20%');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByTestId('portfolio-Me')).toContainText('20% slab');
  await page.goto('/mutual-funds');
  dialog = await open(funds[1].name);
  await expect(figure(dialog, 'Est. STCG Tax')).toHaveText('₹2,34,999');
});

test('mutual funds: allocation by category', async ({ page }, testInfo) => {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  // Value is units × 100. The first two share a category under AMFI's old and new wordings.
  const funds: [code: string, name: string, category: string | null, units: number][] = [
    ['flexi-old', 'E2E Sample Flexi Cap Fund', 'Equity Scheme - Flexi Cap Fund', 2000],
    ['flexi-new', 'E2E Example Flexi Cap Fund', 'Equity Schemes - Flexi Cap Fund', 1000],
    ['small', 'E2E Sample Small Cap Fund', 'Equity Scheme - Small Cap Fund', 2000],
    ['index', 'E2E Sample Nifty 50 Index Fund', 'Other Scheme - Index Funds', 1500],
    ['liquid', 'E2E Sample Liquid Fund', 'Debt Scheme - Liquid Fund', 1000],
    ['gilt', 'E2E Sample Gilt Fund', 'Debt Scheme - Gilt Fund', 500],
    ['arbitrage', 'E2E Sample Arbitrage Fund', 'Hybrid Scheme - Arbitrage Fund', 700],
    ['gold', 'E2E Sample Gold ETF FoF', 'Other Scheme - FoF Domestic', 500],
    ['world', 'E2E Sample World Fund', 'Other Scheme - FoF Overseas', 400],
    ['retire', 'E2E Sample Retirement Fund', 'Solution Oriented Scheme - Retirement Fund', 300],
    ['none', 'E2E Sample Unlisted Fund', null, 100],
  ];
  await adminUpsert(
    'mf_nav_latest',
    funds.map(([code, , category]) => ({
      scheme_code: `e2e-alloc-${code}`,
      category,
      nav: 100,
      nav_date: daysAgo(1),
      prev_nav: 99,
    })),
  );
  const row = (portfolio: string, name: string, code: string | null, units: number) => ({
    owner_id: ownerId,
    portfolio_id: ids[portfolio],
    scheme_name: name,
    scheme_code: code,
    units,
    invested: units * 80,
  });
  await adminInsert('mf_holdings', [
    ...funds.map(([code, name, , units]) => row('Me', name, `e2e-alloc-${code}`, units)),
    row('Wife', 'E2E Sample Liquid Fund', 'e2e-alloc-liquid', 1000),
    row('Me', 'E2E Sample Closed Fund', 'e2e-alloc-small', 0),
    row('Me', 'E2E Sample Fund Without NAV', null, 10),
  ]);

  await useHoldingsSession(page);
  await page.goto('/mutual-funds');
  await choosePortfolio(page, 'Me');
  const views = page.getByRole('tablist', { name: 'Mutual funds' });
  await expect(page.getByLabel('Search funds')).toBeVisible();
  await screenshot(page, 'mf-tabs-holdings', testInfo.project.name);
  await views.getByRole('tab', { name: 'Allocation' }).click();
  await expect(page).toHaveURL(/[?&]view=allocation/);
  await expect(page.getByLabel('Search funds')).toBeHidden();

  const bar = page.locator('app-mf-allocation').getByRole('img');
  await expect(bar).toHaveAttribute(
    'aria-label',
    'Equity ₹6,50,000 (65%), Debt ₹1,50,000 (15%), Hybrid ₹70,000 (7.0%), ' +
      'Gold & silver ₹50,000 (5.0%), Overseas ₹40,000 (4.0%), Other ₹30,000 (3.0%), ' +
      'Not classified ₹10,000 (1.0%)',
  );
  await expect(statCard(page, 'Current value')).toContainText('₹10');
  await expect(page.getByText('1 fund has no AMFI category yet')).toBeVisible();

  const mobile = isMobile(testInfo);
  const list = mobile
    ? page.getByRole('list', { name: 'Allocation by category' })
    : page.getByRole('table', { name: 'Allocation by category' });
  const entry = (name: string) =>
    list.getByRole(mobile ? 'listitem' : 'row').filter({ hasText: name });
  // Old and new wordings are one category of two funds, and the group leads its categories.
  await expect(entry('Flexi Cap').first()).toContainText('₹3,00,000');
  await expect(entry('Flexi Cap').first()).toContainText('30%');
  await expect(entry('Flexi Cap').first()).toContainText('+₹60,000');
  if (!mobile) {
    const cells = async (index: number) =>
      (await list.locator('tbody tr').nth(index).locator('td').allTextContents())
        .slice(0, 7)
        .map((text) => text.trim());
    expect(await cells(0)).toEqual([
      'Equity',
      '4',
      '₹6,50,000',
      '65%',
      '₹5,20,000',
      '+₹1,30,000',
      '+25.00%',
    ]);
    await expect(list.locator('tfoot')).toContainText('₹10,00,000');
    await expect(list.locator('tfoot')).toContainText('100%');
  }
  await page.getByLabel('Details for Equity: Flexi Cap').click();
  const fundValues = page.getByRole('definition').filter({ visible: true });
  await expect(fundValues.filter({ hasText: '₹2,00,000 · 20%' })).toBeVisible();
  await expect(fundValues.filter({ hasText: '₹1,00,000 · 10%' })).toBeVisible();

  for (const theme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: theme });
    const card = expect(page.locator('.holdings-tabs'));
    if (theme === 'dark') await card.not.toHaveCSS('background-color', 'rgb(255, 255, 255)');
    else await card.toHaveCSS('background-color', 'rgb(255, 255, 255)');
    await screenshot(page, `mf-allocation-${theme}`, testInfo.project.name);
  }
  await expectNoHorizontalScroll(page);
  const size = page.viewportSize()!;
  const small = mobile ? { width: 360, height: size.height } : { width: 1280, height: 720 };
  await page.setViewportSize(small);
  await expectNoHorizontalScroll(page);
  await screenshot(page, `mf-allocation-${small.width}`, testInfo.project.name);
  await page.setViewportSize(size);

  // The tab survives a reload, and follows the portfolio switcher.
  await page.reload();
  await expect(views.getByRole('tab', { name: 'Allocation' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await choosePortfolio(page, 'Wife');
  await expect(bar).toHaveAttribute('aria-label', 'Debt ₹1,00,000 (100%)');
  await views.getByRole('tab', { name: 'Holdings' }).click();
  await expect(page).not.toHaveURL(/view=/);
  await expect(page.getByLabel('Search funds')).toBeVisible();
});
