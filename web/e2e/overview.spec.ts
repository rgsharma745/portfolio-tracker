import {
  expect,
  test,
  HOLDINGS_EMAIL,
  adminInsert,
  adminUpsert,
  choosePortfolio,
  ensureUser,
  expectNoHorizontalScroll,
  previewScreenshots,
  seedPortfolios,
  signInWithMagicLink,
  isMobile,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);

test('overview: totals, allocation, history and summary by portfolio', async ({
  page,
}, testInfo) => {
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await adminUpsert('mf_nav_latest', [
    { scheme_code: 'e2e-ov-1', nav: 50, nav_date: daysAgo(1), prev_nav: 49 },
  ]);
  await adminInsert('mf_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name: 'E2E Overview Fund',
      scheme_code: 'e2e-ov-1',
      units: 100,
      invested: 4000,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      scheme_name: 'E2E Overview Fund',
      scheme_code: 'e2e-ov-1',
      units: 20,
      invested: 1200,
    },
  ]);
  await adminInsert('savings_accounts', [
    { owner_id: ownerId, portfolio_id: ids['Wife'], bank: 'E2E Bank', balance: 4000 },
  ]);
  const [card] = await adminInsert('credit_cards', [
    { owner_id: ownerId, portfolio_id: ids['Me'], name: 'E2E Card', bill_day: 1, due_day: 20 },
  ]);
  await adminInsert('card_bills', [
    {
      owner_id: ownerId,
      card_id: card['id'],
      statement_month: daysAgo(0).slice(0, 8) + '01',
      due_date: daysAgo(-10),
      amount: 2500,
    },
  ]);
  await adminInsert('pf_entries', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      company: 'E2E Tech',
      contribution_type: 'monthly',
      wage_month: 'Oct',
      wage_year: 2026,
      transaction_date: daysAgo(0),
      employee_amount: 1800,
      employer_amount: 550,
      pension_amount: 1250,
    },
  ]);
  await adminInsert('ppf_entries', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      account: 'E2E PPF',
      entry_type: 'investment',
      entry_date: daysAgo(0),
      amount: 2000,
    },
  ]);
  // NPS: 40 units at ₹50 (₹49 the day before) in Wife: ₹2,000, +₹40 today.
  await adminUpsert('nps_nav_latest', [
    {
      scheme_code: 'SM990003',
      nav: 50,
      nav_date: daysAgo(1),
      prev_nav: 49,
      prev_nav_date: daysAgo(2),
      is_manual: false,
    },
  ]);
  await adminInsert('nps_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      account: 'E2E PRAN',
      scheme_class: 'E',
      scheme_code: 'SM990003',
      scheme_name: 'E2E Scheme E',
      units: 40,
    },
  ]);
  // FD paying interest out in Wife: worth its principal, ₹2,000.
  await adminInsert('fixed_deposits', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      bank: 'E2E Bank',
      start_date: daysAgo(30),
      maturity_date: daysAgo(-335),
      principal: 2000,
      rate: 7,
      compounding: 'payout',
    },
  ]);
  // PF history starts on the first day above 0 (days before PF existed hold 0).
  const pfOn = (n: number) => (n === 3 ? 0 : 2400 - n * 50);
  await adminInsert(
    'portfolio_snapshots',
    [3, 2, 1].flatMap((n) => [
      {
        owner_id: ownerId,
        portfolio_id: ids['Me'],
        snap_date: daysAgo(n),
        mf_value: 4800 + n,
        stocks_value: 700 + n,
        pf_balance: pfOn(n),
        ppf_balance: 0,
        nps_value: 0,
        fd_value: 0,
      },
      {
        owner_id: ownerId,
        portfolio_id: ids['Wife'],
        snap_date: daysAgo(n),
        mf_value: 950,
        stocks_value: 200,
        pf_balance: 0,
        ppf_balance: 2000 - n * 10,
        nps_value: 2000 - n * 5,
        fd_value: 2000,
      },
    ]),
  );

  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/overview');
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await skipLink.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  // Mutual funds across both portfolios: 120 units × ₹50, with ₹120 day change.
  const balances = page.getByRole('region', { name: 'Balances' });
  const balanceRow = (name: string) =>
    balances.locator('.balance-row').filter({ has: page.getByText(name, { exact: true }) });
  const mutualFunds = balanceRow('Mutual Funds');
  await expect(balanceRow('MF + stocks')).toHaveCount(0);
  await expect(mutualFunds).toContainText('₹6,000');
  await expect(mutualFunds).toContainText('+₹120');
  const headline = page.getByRole('region', { name: 'Networth' });
  await expect(headline).toBeInViewport();
  await expect(headline).toContainText('₹15,850');
  await expect(headline).toContainText('+₹160');
  await expect(mutualFunds).toHaveAttribute('href', '/mutual-funds');
  await expect(balanceRow('Savings')).toContainText('₹4,000');
  await expect(balanceRow('Card dues')).toContainText('₹2,500');
  await expect(balanceRow('Card dues').locator('.balance-amount')).toHaveClass(/app-down/);
  await expect(balanceRow('PF')).toContainText('₹2,350');
  await expect(balanceRow('PPF')).toContainText('₹2,000');
  await expect(balanceRow('NPS')).toContainText('₹2,000');
  await expect(balanceRow('NPS')).toContainText('+₹40');
  await expect(balanceRow('Fixed Deposits')).toContainText('₹2,000');

  for (const name of [
    'Indian Stocks',
    'US Stocks',
    'US Stock Wallet',
    'RSU/ESOP',
    'ESPP',
    'ESPP Wallet',
  ]) {
    await expect(balanceRow(name)).toBeVisible();
  }
  const summaryToggle = page.getByText('By portfolio', { exact: true });
  const allocationToggle = page.getByText('Allocation', { exact: true });
  const historyToggle = page.getByText('History', { exact: true });
  for (const toggle of [historyToggle, allocationToggle, summaryToggle]) {
    await expect(page.locator('details').filter({ has: toggle })).not.toHaveAttribute('open');
  }

  await previewScreenshots(page, 'overview', testInfo.project.name);

  const privacy = page.getByRole('button', { name: 'Hide amounts' });
  await privacy.click();
  await expect(headline).not.toContainText('₹15,850');
  await expect(headline).toContainText('••••');
  await expect(mutualFunds).toContainText('••••');
  await expect(balances).not.toContainText('₹');
  await privacy.click();
  await expect(mutualFunds).toContainText('₹6,000');

  await allocationToggle.press('Enter');
  const allocation = page.getByRole('region', { name: 'Allocation' });
  await expect(allocation.getByRole('img')).toHaveAttribute(
    'aria-label',
    /Mutual Funds ₹6,000 \(33%\).*PF ₹2,350 \(13%\).*PPF ₹2,000 \(11%\).*NPS ₹2,000 \(11%\), Fixed Deposits ₹2,000 \(11%\)/,
  );
  await expect(allocation).toContainText('Savings');
  await historyToggle.press('Enter');
  const history = page.getByRole('region', { name: 'History', exact: true });
  await expect(history.getByRole('img', { name: /Mutual Funds from/ })).toBeVisible();
  await history.getByRole('button', { name: 'Data', exact: true }).click();
  const dataTable = history.getByRole('table', { name: 'Mutual Funds by date' });
  await expect(dataTable.getByRole('row')).toHaveCount(4);
  await expect(dataTable).toContainText('₹5,753');
  await history.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(dataTable).toBeHidden();
  // Switch the chart to the PF balance and back.
  const chooseSeries = async (name: string) => {
    if (mobile) {
      const select = page.getByRole('combobox', { name: 'Asset', exact: true });
      await select.click();
      await page.getByRole('option', { name, exact: true }).click();
      await expect(page.locator('.p-select-overlay')).toBeHidden();
    } else {
      await page
        .getByRole('group', { name: 'Asset' })
        .getByRole('button', { name, exact: true })
        .click();
    }
  };
  if (mobile) {
    await chooseSeries('ESPP');
    await expect(page.getByRole('combobox', { name: 'Asset', exact: true })).toContainText('ESPP');
  }
  await chooseSeries('ESPP Wallet');
  if (mobile) {
    await expect(page.getByRole('combobox', { name: 'Asset', exact: true })).toContainText(
      'ESPP Wallet',
    );
  }
  await chooseSeries('Stocks');
  await history.getByRole('button', { name: 'Data', exact: true }).click();
  await expect(history.getByRole('table', { name: 'Stocks by date' })).toContainText('₹903');
  await history.getByRole('button', { name: 'Chart', exact: true }).click();
  if (mobile) {
    const viewport = page.viewportSize()!;
    await page.setViewportSize({ width: 360, height: viewport.height });
    await expectNoHorizontalScroll(page);
    await page.setViewportSize(viewport);
  }
  await chooseSeries('PF');
  await expect(history.getByRole('img', { name: /PF Balance from/ })).toBeVisible();
  await chooseSeries('PPF');
  await expect(history.getByRole('img', { name: /PPF Balance from/ })).toBeVisible();
  await chooseSeries('NPS');
  await expect(history.getByRole('img', { name: /NPS Value from/ })).toBeVisible();
  await chooseSeries('FD');
  await expect(history.getByRole('img', { name: /FD Value from/ })).toBeVisible();
  await chooseSeries('Mutual Funds');
  await expect(history).toBeVisible();

  await summaryToggle.press('Enter');
  const summary = mobile
    ? page.getByRole('region', { name: 'By portfolio' })
    : page.getByRole('table', { name: 'Summary by portfolio' });
  await expect(summary).toContainText('Wife');
  await expect(summary).toContainText('Family total');
  if (!mobile) {
    await expect(summary.getByRole('columnheader', { name: 'P&L' })).toHaveCSS('text-align', 'end');
    const current = summary.getByRole('cell', { name: '₹5,000', exact: true });
    const currentTotal = summary.getByRole('cell', { name: '₹6,000', exact: true });
    await expect(current).toHaveCSS('padding-top', '14px');
    await expect(currentTotal).toHaveCSS('border-top-width', '2px');
    await expect(currentTotal).toHaveCSS(
      'background-color',
      await current.evaluate((cell) => getComputedStyle(cell).backgroundColor),
    );
  }
  await expectNoHorizontalScroll(page);

  // One portfolio: totals follow the switcher
  await choosePortfolio(page, 'Wife');
  await expect(mutualFunds).toContainText('₹1,000');
  await expect(balanceRow('Card dues')).toContainText('₹0');
  await expect(balanceRow('PF')).toContainText('₹0');
  await expect(balanceRow('PPF')).toContainText('₹2,000');
  await expect(balanceRow('NPS')).toContainText('₹2,000');
  await expect(balanceRow('Fixed Deposits')).toContainText('₹2,000');
  await expect(summary).not.toContainText('Family total');
  await mutualFunds.locator('.balance-amount').click();
  await expect(page).toHaveURL(/\/mutual-funds$/);
});
