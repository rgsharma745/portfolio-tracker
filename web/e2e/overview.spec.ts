import {
  animationsDone,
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
  useHoldingsSession,
  isMobile,
  designPx,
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
  // ₹1,600 contributed, the last ₹100 on the second day of history.
  await adminInsert(
    'nps_contributions',
    [
      { contribution_date: daysAgo(400), contributor: 'self', amount: 1500 },
      { contribution_date: daysAgo(2), contributor: 'employer', amount: 100 },
    ].map((c) => ({
      ...c,
      owner_id: ownerId,
      portfolio_id: ids['Wife'],
      account: 'E2E PRAN',
    })),
  );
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
        // The oldest day predates the India/US split: both markets in one value.
        india_stocks_value: n === 3 ? 703 : 400 - n,
        us_stocks_value: n === 3 ? null : 300 + n * 2,
        // Invested was recorded from the second day.
        mf_invested: n === 3 ? null : 4000,
        india_stocks_invested: n === 3 ? null : 300,
        us_stocks_invested: n === 3 ? null : 200,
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
        india_stocks_value: 150,
        us_stocks_value: 50,
        mf_invested: 900,
        india_stocks_invested: 100,
        us_stocks_invested: 40,
        pf_balance: 0,
        ppf_balance: 2000 - n * 10,
        nps_value: 2000 - n * 5,
        fd_value: 2000,
      },
    ]),
  );

  await useHoldingsSession(page);
  await page.goto('/overview');
  const skipLink = page.getByRole('link', { name: 'Skip to main content' });
  await skipLink.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  // Mutual funds across both portfolios: 120 units × ₹50, with ₹120 day change.
  const balances = page.getByRole('region', { name: 'Balances' });
  const balanceRow = (name: string) =>
    balances.locator('tbody tr,.mobile-row').filter({ has: page.getByText(name, { exact: true }) });
  const mutualFunds = balanceRow('Mutual Funds');
  await expect(balanceRow('MF + stocks')).toHaveCount(0);
  await expect(mutualFunds).toContainText('₹6,000');
  await expect(mutualFunds).toContainText('+₹120');
  const headline = page.getByRole('region', { name: 'Net worth' });
  await expect(headline).toBeInViewport();
  await expect(headline.getByRole('heading', { name: 'Net worth' })).toBeVisible();
  await expect(headline.locator('.lead strong')).toHaveText('₹15,850');
  await expect(headline.locator('.lead b')).toHaveText('+₹160');
  await expect(headline).toContainText('₹15,850');
  await expect(headline).toContainText('+₹160');

  await expect(balanceRow('Savings')).toContainText('₹4,000');
  await expect(page.getByRole('main')).not.toContainText('Card dues');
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
    await expect(balanceRow(name)).toHaveCount(0);
    await expect(balances.getByText('Nothing held in:')).toContainText(name);
  }
  const summaryToggle = page.getByText('By portfolio', { exact: true });
  await expect(page.getByRole('heading', { name: 'Daily contributors' })).toBeVisible();
  await page.getByRole('button', { name: 'Holdings', exact: true }).click();
  await page.getByRole('button', { name: 'Asset types', exact: true }).click();
  await previewScreenshots(page, 'overview', testInfo.project.name);

  const privacy = page.getByRole('button', { name: 'Hide amounts' });
  await privacy.click();
  await expect(headline).not.toContainText('₹15,850');
  await expect(headline).toContainText('••••');
  await expect(mutualFunds).toContainText('••••');
  await expect(balances).not.toContainText('₹');
  await privacy.click();
  await expect(mutualFunds).toContainText('₹6,000');

  const allocation = page.getByRole('region', { name: 'Allocation' });
  const retirement = allocation.getByRole('button', { name: /Retirement/ });
  await retirement.click();
  await expect(mutualFunds).toHaveCount(0);
  await retirement.click();
  await expect(mutualFunds).toBeVisible();
  const history = page.getByRole('region', { name: 'History', exact: true });
  await expect(history.getByRole('img', { name: /Net worth from/ })).toBeVisible();
  await history.getByRole('combobox', { name: 'Asset', exact: true }).click();
  await page.getByRole('option', { name: 'Mutual Funds', exact: true }).click();
  await expect(
    history.getByRole('img', { name: /Mutual Funds from .*₹5,753.*₹5,751\), invested ₹4,900/ }),
  ).toBeVisible();
  await expect(history.getByRole('button', { name: /^(Chart|Data)$/ })).toHaveCount(0);
  await expect(history.getByRole('table')).toHaveCount(0);
  // The asset selector uses the same options on every viewport.
  const asset = history.getByRole('combobox', { name: 'Asset', exact: true });
  const chooseSeries = async (name: string) => {
    await asset.click();
    await expect(page.getByRole('listbox')).toBeVisible();
    await animationsDone(page);
    await page.getByRole('option', { name, exact: true }).click();
    await expect(page.getByRole('listbox')).toBeHidden();
    await expect(asset).toContainText(name);
  };
  await expect(history.locator('.trend small')).toContainText('Balance change · 6M · through');
  await chooseSeries('ESPP');
  await chooseSeries('ESPP Wallet');
  await chooseSeries('All Stocks');
  await expect(history.getByRole('img', { name: /All Stocks from .*₹903.*₹901/ })).toBeVisible();
  await expect(history.getByText('Invested', { exact: true })).toHaveCount(0);
  await chooseSeries('Indian Stocks');
  const investedKey = history.getByText('Invested', { exact: true });
  await expect(investedKey).toBeVisible();
  // The key sits at the chart's right edge, level with the change on the left.
  const keyBox = (await investedKey.boundingBox())!;
  const chartBox = (await history.locator('canvas').boundingBox())!;
  const changeBox = (await history.locator('.trend b').boundingBox())!;
  expect(Math.abs(keyBox.x + keyBox.width - (chartBox.x + chartBox.width))).toBeLessThan(2);
  expect(Math.abs(keyBox.y + keyBox.height / 2 - changeBox.y - changeBox.height / 2)).toBeLessThan(
    2,
  );
  await expect(
    history.getByRole('img', { name: /Indian Stocks from .*₹853.*₹549\), invested ₹400/ }),
  ).toBeVisible();
  await chooseSeries('US Stocks');
  await expect(
    history.getByRole('img', { name: /US Stocks from .*₹354.*₹352\), invested ₹240/ }),
  ).toBeVisible();
  if (mobile) {
    const viewport = page.viewportSize()!;
    for (const width of [viewport.width, 360]) {
      await page.setViewportSize({ width, height: viewport.height });
      for (const selector of ['.drivers', '.chart-controls']) {
        const group = page.locator(selector + ' p-selectbutton');
        await expect(group).toBeVisible();
        const layout = await group.evaluate((el) => {
          const buttons = Array.from(el.children, (b) => b.getBoundingClientRect());
          return {
            full: Math.abs(el.clientWidth - el.parentElement!.clientWidth) <= 2,
            aligned: buttons.every(
              (b) =>
                b.top === buttons[0].top &&
                Math.abs(b.width - buttons[0].width) < 1 &&
                b.height >= 44 &&
                b.width >= 44,
            ),
          };
        });
        expect(layout).toEqual({ full: true, aligned: true });
      }
    }
    await history.getByRole('button', { name: '3M', exact: true }).click();
    await history.getByRole('button', { name: '6M', exact: true }).click();
    await expectNoHorizontalScroll(page);
    await page.setViewportSize(viewport);
  }
  await chooseSeries('PF');
  await expect(history.getByRole('img', { name: /PF Balance from/ })).toBeVisible();
  await chooseSeries('PPF');
  await expect(history.getByRole('img', { name: /PPF Balance from/ })).toBeVisible();
  await chooseSeries('NPS');
  await expect(investedKey).toBeVisible();
  await expect(
    history.getByRole('img', { name: /NPS Value from .*₹1,985.*₹1,995\), invested ₹1,600/ }),
  ).toBeVisible();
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
  if (mobile) {
    await expect(summary.getByRole('article', { name: 'Me' })).toContainText('₹5,000');
    await expect(summary.getByRole('article', { name: 'Family total' })).toContainText('₹6,000');
  } else {
    await expect(summary.getByRole('columnheader', { name: 'P&L' })).toHaveCSS('text-align', 'end');
    const current = summary.getByRole('cell', { name: '₹5,000', exact: true });
    const currentTotal = summary.getByRole('cell', { name: '₹6,000', exact: true });
    await expect(current).toHaveCSS('padding-top', `${designPx(testInfo, 14)}px`);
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
  await expect(balanceRow('PF')).toHaveCount(0);
  await expect(balances.getByText('Nothing held in:')).toContainText(/\bPF\b/);
  await expect(balanceRow('PPF')).toContainText('₹2,000');
  await expect(balanceRow('NPS')).toContainText('₹2,000');
  await expect(balanceRow('Fixed Deposits')).toContainText('₹2,000');
  await expect(summary).not.toContainText('Family total');
  await mutualFunds.locator('.balance-amount').click();
  await expect(page).toHaveURL(/\/mutual-funds$/);
});
