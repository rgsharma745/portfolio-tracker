import { reportFilters } from './support/report-filters';
import AxeBuilder from '@axe-core/playwright';
import type { Page, TestInfo } from '@playwright/test';
import {
  cancelAndDiscard,
  animationsDone,
  expect,
  expectNoHorizontalScroll,
  screenshot,
  test,
  HOLDINGS_EMAIL,
  adminDelete,
  adminInsert,
  adminSelect,
  adminUpsert,
  chooseOption,
  choosePortfolio,
  connectPortfolios,
  ensureUser,
  isMobile,
  designPx,
  seedPortfolios,
  useHoldingsSession,
} from './support/fixtures';
import { seedScheduleFa } from './support/schedule-fa';

test.use({ storageState: { cookies: [], origins: [] } });
// Every audit seeds its own worker's user, and screenshot paths include the theme.
test.describe.configure({ mode: 'parallel' });

const PAGES = [
  '/overview',
  '/mutual-funds',
  '/sip-redemptions',
  '/stocks/india',
  '/stocks/us',
  '/dividends',
  '/rsu-esop',
  '/espp',
  '/schedule-fa',
  '/savings',
  '/pf',
  '/ppf',
  '/nps',
  '/fd',
  '/insurance',
  '/expenses',
  '/cards',
  '/cards/year',
  '/settings',
];
/** WCAG 2.1 A and AA, the level docs/UI_SPEC.md asks for. */
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'];

const today = new Date().toISOString().slice(0, 10);
const monthStart = new Date().toISOString().slice(0, 8) + '01';

/** The two small text sizes in design px. Desktop density would shrink them below 12px: 15 × 0.8. */
function smallPx(testInfo: TestInfo) {
  return isMobile(testInfo) ? { support: 13, label: 14 } : { support: 15, label: 15 };
}

// Compare rendered styles across the seeded pages, including component theme overrides.
async function checkTypography(page: Page, path: string, testInfo: TestInfo) {
  const mismatches = await page.locator('main').evaluate(
    (main, { phone, scale, small }) => {
      const errors: string[] = [];
      const isSize = (value: string, px: number) =>
        Math.abs(Number.parseFloat(value) - px * scale) < 0.01;
      function check(selector: string, size: number, weight: number, family: string) {
        for (const element of main.querySelectorAll(selector)) {
          if (!element.getClientRects().length) continue;
          const style = getComputedStyle(element);
          if (
            !isSize(style.fontSize, size) ||
            style.fontWeight !== String(weight) ||
            !style.fontFamily.includes(family)
          ) {
            errors.push(
              selector +
                ' rendered as ' +
                style.fontSize +
                ' / ' +
                style.fontWeight +
                ' / ' +
                style.fontFamily,
            );
          }
        }
      }
      // Use the same single-panel summary as Mutual Funds and Stocks on each report.
      for (const grid of main.querySelectorAll('.stat-grid')) {
        if (!grid.closest('.app-card.holdings-summary') || getComputedStyle(grid).gap !== '0px') {
          errors.push('Summary figures should share one panel without gaps between cells');
        }
        const valueTops = new Map<number, number>();
        for (const cell of grid.querySelectorAll('.stat-card')) {
          const style = getComputedStyle(cell);
          if (
            style.borderTopWidth !== '0px' ||
            !['top', 'right', 'bottom', 'left'].every((side) =>
              isSize(style.getPropertyValue('padding-' + side), 12),
            ) ||
            !isSize(style.gap, 4)
          ) {
            errors.push('Summary cells should use the shared borderless layout');
          }
          const value = cell.querySelector('.stat-value');
          if (!value) continue;
          const row = cell.getBoundingClientRect().top;
          const top = value.getBoundingClientRect().top;
          if (valueTops.has(row) && valueTops.get(row) !== top) {
            errors.push('Summary values in the same row should line up below wrapped labels');
          }
          valueTops.set(row, top);
        }
      }
      check('.stat-label', small.support, 500, 'Inter');
      check('.primary-stat .stat-value.app-num', phone ? 20 : 24, 500, 'JetBrains Mono');
      check(
        'app-stat-card:not(.primary-stat) .stat-value.app-num',
        phone ? 18 : 22,
        500,
        'JetBrains Mono',
      );
      check('.section-title, .detail-tabs p-tab', 16, 600, 'Inter');
      check('.app-account-value', 18, 600, 'JetBrains Mono');
      check(
        '.app-list-value, .app-table-totals td > .app-num:not(.cell-sub)',
        16,
        600,
        'JetBrains Mono',
      );
      check('.app-table-header th', small.label, 600, 'Inter');
      check('.app-table-body td', 16, 400, 'Inter');
      check('.stat-note, .entry-meta, .year-lines', small.support, 400, 'Inter');
      return [...new Set(errors)];
    },
    { phone: isMobile(testInfo), scale: designPx(testInfo, 1), small: smallPx(testInfo) },
  );
  expect(mismatches, path).toEqual([]);
}

declare const axe: typeof import('axe-core');

async function auditViolations(page: Page, preserveFocus: boolean) {
  // Reuse the engine installed once per document for each tab, sheet and theme.
  // AxeBuilder handles merging results if the app ever embeds other frames.
  if (page.frames().length === 1) {
    return page.evaluate(async (tags) => {
      const results = await axe.run(document, {
        runOnly: { type: 'tag', values: tags },
        resultTypes: ['violations'],
      });
      return results.violations;
    }, TAGS);
  }
  const { violations } = await new AxeBuilder({ page })
    .setLegacyMode(preserveFocus)
    .options({ resultTypes: ['violations'] })
    .withTags(TAGS)
    .analyze();
  return violations;
}

async function audit(page: Page, where: string, preserveFocus = false) {
  await animationsDone(page); // fading dialogs and overlays would fail the contrast check
  const violations = await auditViolations(page, preserveFocus);
  const report = violations.map(
    (v) =>
      `${where} ${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => `${n.target} ${n.failureSummary ?? ''}`).join('\n  ')}`,
  );
  expect(report, report.join('\n')).toEqual([]);
}

async function auditTextButton(page: Page, selector: string, label: string, canHover: boolean) {
  const button = page.locator(selector);
  await expect(button).toHaveText(label);
  await page.mouse.move(0, 0);

  async function checkContrast(state: string) {
    await animationsDone(page);
    // Axe's default blank results page would dismiss DatePicker when it loses focus.
    const { passes, violations } = await new AxeBuilder({ page })
      .setLegacyMode()
      .include(selector)
      .withRules(['color-contrast'])
      .analyze();
    expect(violations, `${label} text contrast when ${state}`).toEqual([]);
    expect(
      passes.map((rule) => rule.id),
      `${label} was checked when ${state}`,
    ).toContain('color-contrast');
  }

  await checkContrast('idle');
  if (canHover) {
    await button.hover();
    await expect(page.locator(`${selector}:hover`)).toHaveCount(1);
    await checkContrast('hovered');
    await page.mouse.move(0, 0);
  }

  // Set keyboard modality without scrolling the dialog, which closes DatePicker.
  await page.keyboard.press('F2');
  await button.evaluate((element) => element.focus({ preventScroll: true }));
  await expect(button).toBeFocused();
  await expect(page.locator(`${selector}:focus-visible`)).toHaveCount(1);
  await expect(button).toHaveCSS('outline-style', 'solid');
  await checkContrast('keyboard-focused');
}

type Theme = 'light' | 'dark';

/** US stocks › Sync from INDmoney: the token, a comparison with each kind of row, and a failure. */
async function auditIndmoneySync(page: Page, theme: string): Promise<void> {
  const holding = (securityId: string, symbol: string, quantity: number) => ({
    securityId,
    symbol,
    quantity,
    avgPrice: 50,
    invested: quantity * 50,
    updatedAt: '2026-12-20T14:00:00Z',
  });
  let failing = false;
  await page.route('**/api/indmoney/*', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/profile')) {
      const accounts = [{ status: 'OPEN', ending: '1234' }];
      await route.fulfill({ json: { userId: '202', accounts } });
    } else if (failing) {
      await route.fulfill({ status: 502, json: { message: 'INDmoney is not available.' } });
    } else if (path.endsWith('/holdings')) {
      const holdings = [holding('1', 'E2EUSA11Y', 2.5), holding('2', 'E2ENEWA11Y', 7)];
      await route.fulfill({ json: { holdings, nextOffset: null } });
    } else {
      await route.fulfill({ json: { wallets: [] } });
    }
  });
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await page.getByRole('button', { name: 'Sync from INDmoney' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sync from INDmoney' });
  await chooseOption(dialog.getByRole('combobox', { name: 'Portfolio' }), 'Me');
  await dialog.getByLabel('Access token').fill('sample');
  await audit(page, `${theme} INDmoney token`);
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await expect(dialog.getByRole('heading', { name: 'INDmoney user 202' })).toBeVisible();
  await audit(page, `${theme} INDmoney account`);
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog).toContainText('2 rows compared.');
  await audit(page, `${theme} INDmoney comparison`);
  failing = true;
  await dialog.getByRole('button', { name: 'Refresh' }).click();
  await expect(dialog.getByRole('alert')).toHaveCount(2);
  await audit(page, `${theme} INDmoney failure`);
  await dialog.locator('.dialog-actions').getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  // A saved sync: both views of the holdings, and the question before deleting it.
  failing = false;
  const usOwner = await ensureUser(HOLDINGS_EMAIL);
  const [synced] = await adminSelect('portfolios', { owner_id: `eq.${usOwner}`, name: 'eq.Me' });
  const portfolio = { owner_id: usOwner, portfolio_id: synced['id'] };
  await adminInsert('us_syncs', [{ ...portfolio, cash: 250 }]);
  await adminInsert('us_sync_holdings', [
    { ...portfolio, symbol: 'E2ENEWA11Y', quantity: 7, avg_price: 50, invested: 350 },
  ]);
  await page.reload();
  await expect(page.getByRole('button', { name: 'From trades' })).toBeVisible();
  await audit(page, `${theme} US stocks from INDmoney`);
  await page.getByRole('button', { name: /^Shares differ: / }).click();
  const differs = page.getByRole('dialog', { name: 'Shares differ' });
  await expect(differs).toBeVisible();
  await audit(page, `${theme} US stocks shares differ`);
  await differs.getByRole('button', { name: 'Close' }).click();
  await expect(differs).toBeHidden();
  const trades = page.getByRole('button', { name: 'From trades' });
  await trades.click();
  await expect(trades).toHaveAttribute('aria-pressed', 'true');
  await audit(page, `${theme} US stocks from trades`);
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await page.getByRole('button', { name: 'Sync from INDmoney' }).click();
  await chooseOption(dialog.getByRole('combobox', { name: 'Portfolio' }), 'Me');
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click();
  await audit(page, `${theme} INDmoney delete sync`);
  await adminDelete('us_syncs', { portfolio_id: `eq.${synced['id']}` });
  await page.reload();
  await expect(page.getByRole('button', { name: 'From trades' })).toHaveCount(0);

  // A portfolio without US trades gets the import preview, with a holding INDmoney no longer has.
  const holdingsOwner = await ensureUser(HOLDINGS_EMAIL);
  const [wife] = await adminSelect('portfolios', {
    owner_id: `eq.${holdingsOwner}`,
    name: 'eq.Wife',
  });
  const [old] = await adminInsert('stock_holdings', [
    {
      owner_id: holdingsOwner,
      portfolio_id: wife['id'],
      market: 'US',
      currency: 'USD',
      symbol: 'E2EOLDA11Y',
      quantity: 1,
      invested: 10,
    },
  ]);
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await page.getByRole('button', { name: 'Sync from INDmoney' }).click();
  await chooseOption(dialog.getByRole('combobox', { name: 'Portfolio' }), 'Wife');
  await dialog.getByLabel('Access token').fill('sample');
  await dialog.getByRole('button', { name: 'Connect' }).click();
  await dialog.getByRole('button', { name: 'Compare' }).click();
  await expect(dialog).toContainText('Missing from INDmoney (1)');
  await audit(page, `${theme} INDmoney import`);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await adminDelete('stock_holdings', { id: `eq.${old['id']}` });

  // With a saved Client ID the dialog asks for the MPIN and code.
  const owner = await ensureUser(HOLDINGS_EMAIL);
  const [me] = await adminSelect('portfolios', { owner_id: `eq.${owner}`, name: 'eq.Me' });
  await adminInsert('indmoney_accounts', [
    { owner_id: owner, portfolio_id: me['id'], client_id: 'sample-client' },
  ]);
  await page.reload();
  await page.getByRole('button', { name: 'Holdings actions' }).click();
  await page.getByRole('button', { name: 'Sync from INDmoney' }).click();
  // The only portfolio with a Client ID, so it is named instead of asked for.
  await expect(dialog).toContainText('Syncing into Me');
  await expect(dialog.getByLabel('Authenticator code')).toBeVisible();
  await audit(page, `${theme} INDmoney MPIN and code`);
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  await adminDelete('indmoney_accounts', { owner_id: `eq.${owner}` });
}

/**
 * The data the audited pages and dialogs show, so populated states (and their warning tags)
 * are audited rather than empty ones. Resets the user's portfolios first.
 */
async function seedAuditData(): Promise<void> {
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Wife']);
  await connectPortfolios(ownerId, [ids['Wife']]);
  await adminUpsert('mf_nav_latest', [
    {
      scheme_code: 'e2e-a11y-1',
      nav: 50,
      nav_date: today,
      prev_nav: 49,
      category: 'Equity Scheme - Flexi Cap Fund',
    },
  ]);
  await adminUpsert('stock_price_latest', [
    {
      market: 'IN',
      symbol: 'E2EA11Y',
      close: 120,
      price_date: today,
      prev_close: 125,
      source: 'nse',
    },
  ]);
  await adminUpsert('fx_latest', [{ pair: 'USDINR', rate: 85, rate_date: today }]);
  const [mfHolding] = await adminInsert('mf_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      scheme_name: 'E2E Accessible Fund',
      scheme_code: 'e2e-a11y-1',
      folio: 'e2e-a11y-folio',
      // 30 more than the history, so the dialog's "not split" note is audited too.
      units: 130,
      invested: 4000,
    },
  ]);
  // More than one page, so the audit covers the pager too.
  await adminInsert(
    'mf_transactions',
    Array.from({ length: 12 }, (_, i) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      source_key: `b${i}`.padEnd(64, 'b'),
      scheme_code: 'e2e-a11y-1',
      scheme_name: 'E2E Accessible Fund',
      folio: 'e2e-a11y-folio',
      transaction_date: new Date(Date.now() - (400 + i) * 86_400_000).toISOString().slice(0, 10),
      transaction_type: 'PURCHASE_SIP',
      description: 'SIP purchase',
      amount: 4000,
      units: 100,
      nav: 40,
      balance: 100,
    })),
  );
  await adminInsert('mf_xirr', [
    {
      owner_id: ownerId,
      scope: 'position',
      portfolio_id: ids['Me'],
      holding_id: mfHolding['id'],
      xirr: 0.25,
      as_of: today,
    },
  ]);
  await adminInsert('stock_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'IN',
      symbol: 'E2EA11Y',
      currency: 'INR',
      quantity: 10,
      invested: 1300,
    },
  ]);
  // One stock with fewer trades than shares held, and one fully sold.
  const stockTrade = { owner_id: ownerId, portfolio_id: ids['Me'], quantity: 4, price: 100 };
  await adminInsert('stock_trades', [
    { ...stockTrade, symbol: 'E2EA11Y', entry_date: '2025-06-02', side: 'buy' },
    { ...stockTrade, symbol: 'E2EA11YT', entry_date: '2025-06-03', side: 'buy' },
    { ...stockTrade, symbol: 'E2EA11YT', entry_date: '2026-06-03', side: 'sell', price: 120 },
  ]);
  await adminInsert('foreign_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'US',
      currency: 'USD',
      symbol: 'E2EUSA11Y',
      quantity: 2,
      invested: 100,
    },
  ]);
  const [{ id: securityId }] = await adminInsert('equity_securities', [
    { owner_id: ownerId, name: 'E2E Emmy', market: 'IN', currency: 'INR', symbol: 'E2EA11Y' },
  ]);
  const [{ id: grantId }] = await adminInsert('equity_grants', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      security_id: securityId,
      kind: 'RSU',
      label: 'E2E 2025',
      granted_on: '2025-03-15',
      quantity: 100,
    },
  ]);
  await adminInsert('equity_events', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      grant_id: grantId,
      kind: 'vest',
      occurred_on: '2025-06-15',
      allotted_on: '2025-06-15',
      quantity: 40,
      tax_units: 12,
      fmv: 100,
      currency: 'INR',
      fx: 1,
    },
  ]);
  await adminInsert('savings_accounts', [
    { owner_id: ownerId, portfolio_id: ids['Wife'], bank: 'E2E Bank', balance: 4000 },
  ]);
  const pf = { owner_id: ownerId, portfolio_id: ids['Me'], company: 'E2E Tech' };
  await adminInsert('pf_entries', [
    {
      ...pf,
      contribution_type: 'monthly',
      wage_month: 'Oct',
      wage_year: 2026,
      transaction_date: today,
      employee_amount: 1800,
      employer_amount: 550,
      pension_amount: 1250,
    },
    {
      ...pf,
      contribution_type: 'interest',
      wage_month: null,
      wage_year: null,
      transaction_date: '2026-08-20',
      employee_amount: 1000,
      employer_amount: 500,
      pension_amount: 0,
    },
  ]);
  // PPF, with one year over the ₹1.5 lakh limit so the warning tag is audited too.
  const ppf = { owner_id: ownerId, portfolio_id: ids['Me'], account: 'E2E PPF' };
  await adminInsert('ppf_entries', [
    { ...ppf, entry_type: 'investment', entry_date: today, amount: 100000 },
    { ...ppf, entry_type: 'investment', entry_date: today, amount: 60000 },
    { ...ppf, entry_type: 'interest', entry_date: '2026-03-31', amount: 7100 },
  ]);
  // Dividends: an Indian and a US one (rupees and dollars), so both tags and the $ line show.
  const dividend = { owner_id: ownerId, portfolio_id: ids['Me'] };
  await adminInsert('dividends', [
    { ...dividend, market: 'IN', symbol: 'E2EDIVA', paid_on: today, amount_inr: 1500 },
    {
      ...dividend,
      market: 'US',
      symbol: 'E2EDIVUS',
      paid_on: today,
      amount_inr: 1700,
      amount_usd: 20,
    },
  ]);
  // NPS: two schemes, one without a NAV so the warning tag is audited too.
  await adminUpsert('nps_nav_latest', [
    { scheme_code: 'SM990002', nav: 50, nav_date: today, prev_nav: 49, is_manual: false },
  ]);
  const nps = { owner_id: ownerId, portfolio_id: ids['Me'], account: 'E2E PRAN' };
  await adminInsert('nps_holdings', [
    {
      ...nps,
      scheme_class: 'E',
      scheme_code: 'SM990002',
      scheme_name: 'E2E Scheme E',
      units: 100,
      units_as_of: today,
    },
    {
      ...nps,
      scheme_class: 'G',
      scheme_code: 'SM990404',
      scheme_name: 'E2E Scheme G',
      units: 10,
      units_as_of: today,
    },
  ]);
  await adminInsert('nps_contributions', [
    { ...nps, contributor: 'self', contribution_date: '2025-06-15', amount: 3000 },
    { ...nps, contributor: 'employer', contribution_date: '2025-06-15', amount: 1500 },
  ]);
  // FDs: one active, one maturing within 30 days and one matured, so every tag is audited.
  const fd = {
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    principal: 100000,
    rate: 7.1,
    compounding: 'quarterly',
  };
  const shift = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  await adminInsert('fixed_deposits', [
    { ...fd, bank: 'E2E Bank', start_date: shift(-100), maturity_date: shift(265) },
    { ...fd, bank: 'E2E Soon', start_date: shift(-340), maturity_date: shift(25) },
    {
      ...fd,
      bank: 'E2E Old',
      start_date: shift(-400),
      maturity_date: shift(-35),
      compounding: 'payout',
    },
  ]);
  const policy = {
    owner_id: ownerId,
    portfolio_id: ids['Me'],
    policy_type: 'savings',
    plan_name: 'E2E Endowment',
    policy_number: 'E2E-001',
    cover_amount: 1000000,
    premium: 24000,
    premium_frequency: 'yearly',
    start_date: shift(-1000),
    maturity_amount: 1500000,
  };
  const [life] = await adminInsert('insurance_policies', [
    { ...policy, insurer: 'E2E Life', next_due_date: shift(10), end_date: shift(4000) },
    { ...policy, insurer: 'E2E Late', next_due_date: shift(-3), end_date: shift(4000) },
    { ...policy, insurer: 'E2E Paid', next_due_date: null, end_date: shift(4000) },
    { ...policy, insurer: 'E2E Done', next_due_date: null, end_date: shift(-10) },
  ]);
  await adminInsert('insurance_payments', [
    { owner_id: ownerId, policy_id: life['id'], paid_on: today, amount: 24000 },
  ]);
  const [card] = await adminInsert('credit_cards', [
    { owner_id: ownerId, portfolio_id: ids['Me'], name: 'E2E Card', bill_day: 1, due_day: 20 },
  ]);
  await adminInsert('card_bills', [
    {
      owner_id: ownerId,
      card_id: card['id'],
      statement_month: monthStart,
      due_date: today,
      amount: 2500,
    },
  ]);
  await seedExpenses(ownerId, ids);
}

/** A category over its budget, one within it, income, and recurring items due and not due. */
async function seedExpenses(ownerId: string, ids: Record<string, string>): Promise<void> {
  const own = { owner_id: ownerId };
  const [food, rent, pay] = await adminInsert('expense_categories', [
    { ...own, name: 'E2E Food', kind: 'expense' },
    { ...own, name: 'E2E Rent', kind: 'expense' },
    { ...own, name: 'E2E Salary', kind: 'income' },
  ]);
  const mine = { ...own, portfolio_id: ids['Me'] };
  await adminInsert('expense_budgets', [
    { ...mine, category_id: food['id'], from_month: monthStart, amount: 1000 },
    { ...mine, category_id: rent['id'], from_month: monthStart, amount: 30_000 },
  ]);
  const entry = { ...mine, spent_on: monthStart, paid_by: 'upi', note: 'E2E note' };
  await adminInsert('expense_entries', [
    { ...entry, category_id: food['id'], amount: 1200 },
    { ...entry, category_id: rent['id'], amount: 20_000 },
    { ...entry, category_id: pay['id'], amount: 50_000, paid_by: null },
  ]);
  const item = { ...mine, day_of_month: 1, start_month: monthStart, amount: 500, is_active: true };
  await adminInsert('recurring_expenses', [
    { ...item, category_id: rent['id'] },
    { ...item, category_id: food['id'] },
    { ...item, category_id: food['id'], is_active: false },
  ]);
}

/** Seeds the audit data and opens every page in the given theme. */
async function prepare(page: Page, theme: Theme): Promise<void> {
  await seedAuditData();
  await page.addInitScript({ path: require.resolve('axe-core/axe.min.js') });
  await page.addInitScript((mode) => localStorage.setItem('pt.theme', mode), theme);
}

// Pages and each area's dialogs are separate tests so each stays well inside the time limit on
// CI (a shared runner recording coverage). Add a new area's dialogs as their own test: one long
// test ran out of time when Dividends, and later insurance payments, were added.
for (const theme of ['light', 'dark'] as const) {
  test(`accessibility: Schedule FA with data passes WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }, testInfo) => {
    await seedScheduleFa(await ensureUser(HOLDINGS_EMAIL));
    await page.addInitScript({ path: require.resolve('axe-core/axe.min.js') });
    await page.addInitScript((mode) => localStorage.setItem('pt.theme', mode), theme);
    await useHoldingsSession(page);
    await page.goto('/schedule-fa');
    await page.locator('main').getByRole('button', { name: 'Me', exact: true }).click();
    await expect(page.getByText('Incomplete')).toBeVisible();
    await checkTypography(page, '/schedule-fa', testInfo);
    await audit(page, `${theme} /schedule-fa holdings`);
    const filters = reportFilters(page);
    await filters.tick('Type', 'RSU');
    await audit(page, `${theme} /schedule-fa type filter`);
    await filters.sheet.getByRole('button', { name: 'Close', exact: true }).click();

    await page.getByRole('tab', { name: /^To check/ }).click();
    await audit(page, `${theme} /schedule-fa issues`);
    await page.getByRole('button', { name: 'Add details' }).click();
    const details = page.getByRole('dialog', { name: /^Company details/ });
    await audit(page, `${theme} Company details dialog`);
    await details.getByRole('button', { name: 'Cancel' }).click();
    await expect(details).toBeHidden();

    await page.getByRole('button', { name: 'Schedule FA actions' }).click();
    await page.getByRole('button', { name: 'Download CSV' }).click();
    await expect(page.getByRole('dialog', { name: /incomplete file/ })).toBeVisible();
    await audit(page, `${theme} incomplete download dialog`);
  });

  test(`accessibility: every page passes WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(90_000);
    await prepare(page, theme);
    await page.goto('/login');
    await audit(page, `${theme} /login`);
    if (process.env['SPARKED_PREVIEW'] === '1') {
      await screenshot(page, `sparked-login-${theme}`, testInfo.project.name);
    }

    await useHoldingsSession(page);
    for (const path of PAGES) {
      await page.goto(path);
      // Before Angular mounts the route there are no busy elements either.
      await page.waitForFunction(
        () =>
          document.querySelector('main router-outlet + *') &&
          !document.querySelector('[aria-busy="true"]'),
      );
      if (path === '/overview') {
        await audit(page, `${theme} ${path} collapsed`);
        if (isMobile(testInfo)) {
          await page.getByRole('button', { name: 'More', exact: true }).click();
          const sheet = page.getByRole('dialog', { name: 'More' });
          await expect(sheet.getByRole('group', { name: 'Portfolio' })).toHaveCount(0);
          await audit(page, `${theme} More sheet`);
          await sheet.getByRole('button', { name: 'Close', exact: true }).click();
          await expect(sheet).toBeHidden();
        } else {
          const collapse = page.getByRole('button', { name: 'Collapse sidebar' });
          await collapse.click();
          await audit(page, `${theme} collapsed desktop sidebar`);
          await page.getByRole('button', { name: 'Expand sidebar' }).click();
        }
        await page.getByRole('button', { name: /^Change portfolio:/ }).click();
        const chooser = page.getByRole('dialog', { name: 'Choose portfolio' });
        await expect(chooser.getByRole('group', { name: 'Portfolio' })).toBeVisible();
        await audit(page, `${theme} portfolio sheet`);
        await page.keyboard.press('Escape');
        await expect(chooser).toBeHidden();
        for (const title of ['By portfolio']) {
          await page.getByText(title, { exact: true }).press('Enter');
        }
      }
      if (path === '/mutual-funds') {
        const list = page
          .getByRole('list', { name: 'Mutual fund holdings' })
          .or(page.getByRole('table', { name: 'Mutual fund holdings' }));
        await expect(list).toContainText('XIRR');
        await list.getByText('E2E Accessible Fund').first().click();
        const transactions = page.getByRole('dialog', { name: 'E2E Accessible Fund' });
        await expect(transactions).toBeVisible();
        await audit(page, `${theme} ${path} fund transactions`);
        await transactions.getByRole('button', { name: 'Close', exact: true }).click();
        const views = page.getByRole('tablist', { name: 'Mutual funds' });
        await views.getByRole('tab', { name: 'Allocation' }).click();
        const details = page.locator('app-mf-allocation').getByLabel(/^Details for /);
        await details.first().click();
        await audit(page, `${theme} ${path} allocation`);
        await views.getByRole('tab', { name: 'Holdings' }).click();
      }
      await audit(page, `${theme} ${path}`);
      await checkTypography(page, path, testInfo);
      // Tabs that share a row with list commands (not a list toolbar inside a panel).
      const report = page.locator('.detail-tabs .list-tools:has(> p-tablist)');
      const tabList = page.locator('.detail-tabs p-tablist:visible');
      if (await tabList.isVisible()) {
        const bounds = await tabList.evaluate((el) => ({
          width: el.getBoundingClientRect().width,
          tabs: Array.from(el.querySelectorAll('p-tab')).reduce(
            (sum, tab) => sum + tab.getBoundingClientRect().width,
            0,
          ),
        }));
        expect(bounds.width).toBeLessThanOrEqual(bounds.tabs + 2);
      }
      if (await report.locator('.list-commands').isVisible()) {
        const tabs = (await report.locator('p-tablist').boundingBox())!;
        const controls = (await report.locator('.list-commands').boundingBox())!;
        const gap = Math.max(controls.x - tabs.x - tabs.width, controls.y - tabs.y - tabs.height);
        expect(gap).toBeGreaterThanOrEqual(designPx(testInfo, 15));
      }
      const viewport = page.viewportSize();
      if (viewport && isMobile(testInfo)) {
        await page.setViewportSize({ ...viewport, width: 360 });
        await expectNoHorizontalScroll(page);
        for (const toolbar of await page.locator('.list-commands:visible').all()) {
          const controls = await toolbar.getByRole('button').evaluateAll((buttons) =>
            buttons.map((button) => {
              const { y, width, height } = button.getBoundingClientRect();
              return { center: y + height / 2, width, height };
            }),
          );
          expect(controls.length).toBeGreaterThan(0);
          for (const control of controls) {
            expect(control.center).toBeCloseTo(controls[0].center, 0);
            expect(Math.min(control.width, control.height)).toBeGreaterThanOrEqual(44);
          }
        }
        await page.setViewportSize(viewport);
      }
      if (process.env['SPARKED_PREVIEW'] === '1') {
        await page.evaluate(() => window.scrollTo(0, 0));
        await screenshot(page, `sparked-${path.slice(1)}-${theme}`, testInfo.project.name);
      }
      if (path === '/stocks/us') {
        await page
          .getByRole('button', { name: isMobile(testInfo) ? /^E2EUSA11Y/ : 'Edit E2EUSA11Y' })
          .click();
        const adjustment = page.getByRole('dialog', { name: 'Edit holding · E2EUSA11Y' });
        await expect(adjustment.getByLabel('Share count')).toBeVisible();
        await audit(page, `${theme} US stock manual override`);
        await adjustment.getByRole('button', { name: 'Cancel' }).click();
        await expect(adjustment).toBeHidden();
        await auditIndmoneySync(page, theme);
        const views = page.getByRole('tablist', { name: 'US stocks' });
        for (const view of ['Wallet', 'Trades']) {
          await views.getByRole('tab', { name: view, exact: true }).click();
          await expect(page.getByRole('region', { name: `US ${view}`, exact: true })).toBeVisible();
          await audit(page, `${theme} US ${view}`);
          const label = view === 'Wallet' ? 'Import wallet CSV' : 'Import trades CSV';
          await page.getByRole('button', { name: 'Ledger actions' }).click();
          await page.getByRole('button', { name: label }).click();
          const editor = page.getByRole('dialog', { name: label });
          await expect(editor).toBeVisible();
          await audit(page, `${theme} ${label}`);
          await editor.getByRole('button', { name: 'Cancel' }).click();
          await expect(editor).toBeHidden();
          if (view === 'Wallet') {
            await page.getByRole('button', { name: 'Ledger actions' }).click();
            await page.getByRole('button', { name: 'Import dividend CSV' }).click();
            const dividendImporter = page.getByRole('dialog', { name: 'Import dividend CSV' });
            await expect(
              dividendImporter.getByRole('button', { name: 'Choose file' }),
            ).toBeVisible();
            await audit(page, `${theme} US wallet dividend import`);
            await dividendImporter.getByRole('button', { name: 'Cancel' }).click();
            await expect(dividendImporter).toBeHidden();
            await audit(page, `${theme} US wallet dividend credits`);
            await page.getByRole('button', { name: 'Ledger actions' }).click();
            await page.getByRole('button', { name: 'Add dividend credit' }).click();
            const dividendEditor = page.getByRole('dialog', { name: 'Add dividend credit' });
            await expect(dividendEditor.getByLabel('Symbol')).toBeVisible();
            await audit(page, `${theme} US wallet add dividend`);
            await dividendEditor.getByRole('button', { name: 'Cancel' }).click();
            await expect(dividendEditor).toBeHidden();
          }
        }
      }

      if (path === '/sip-redemptions') {
        await page.getByRole('tab', { name: 'Financial year', exact: true }).click();
        await page
          .getByRole('button', { name: /^FY 20/ })
          .first()
          .click();
        const breakdown = page.getByRole('dialog', { name: /^FY 20/ });
        await expect(breakdown.getByText('E2E Accessible Fund')).toBeVisible();
        await audit(page, `${theme} ${path} breakdown`);
        await breakdown.getByRole('button', { name: 'Close period breakdown' }).click();
      }
      if (path === '/settings') {
        await page.getByRole('button', { name: 'Edit Me', exact: true }).click();
        const edit = page.getByRole('dialog', { name: 'Edit portfolio' });
        await expect(edit.getByRole('combobox', { name: 'Income tax slab' })).toBeVisible();
        await audit(page, `${theme} /settings edit portfolio`);
        await screenshot(page, `portfolio-dialog-${theme}`, testInfo.project.name);
        await edit.getByRole('button', { name: 'Cancel' }).click();
        await expect(edit).toBeHidden();
        for (const [kind, required] of [
          ['Zerodha', 'Enter the API secret for this API key.'],
          ['CAMS', 'Enter a PDF password.'],
        ]) {
          await page.getByRole('button', { name: `Connect ${kind} for Me` }).click();
          const add = page.getByRole('dialog', { name: `Connect ${kind} for Me` });
          await add.getByRole('button', { name: 'Save' }).click();
          await expect(add.getByText(required)).toBeVisible();
          await audit(page, `${theme} /settings connect ${kind}`);
          await screenshot(page, `connect-${kind}-${theme}`, testInfo.project.name);
          await add.getByRole('button', { name: 'Cancel' }).click();
          await expect(add).toBeHidden();
        }
        const picker = page.getByRole('group', { name: 'Accent colour' });
        for (const choice of await picker.getByRole('radio').all()) {
          if (await choice.isChecked()) continue;
          await choice.check();
          await expect(picker.locator('label:has(.pi-check) input')).toHaveValue(
            await choice.inputValue(),
          );
          await audit(page, `${theme} /settings ${await choice.inputValue()}`);
        }
      }
      if (path === '/savings') {
        await page.getByRole('tab', { name: 'History' }).click();
        await expect(page.getByText(/This chart needs at least two/)).toBeVisible();
        await audit(page, theme + ' savings history');
      }
      const detailTabs =
        path === '/pf'
          ? ['Companies', 'Passbook']
          : path === '/ppf'
            ? ['Yearly balances', 'Passbook']
            : path === '/nps'
              ? ['Schemes', 'Yearly contributions', 'Contributions']
              : [];
      for (const tab of detailTabs) {
        await page.getByRole('tab', { name: tab, exact: true }).click();
        await expect(page.getByRole('tabpanel', { name: tab, exact: true })).toBeVisible();
        await audit(page, `${theme} ${path} ${tab}`);
      }
    }
  });

  test(`accessibility: stock dialogs pass WCAG 2.1 AA checks (${theme})`, async ({ page }) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    await page.goto('/stocks/india');
    const actions = page.getByRole('button', { name: 'Holdings actions' });
    await actions.click();
    await expect(page.getByRole('button', { name: 'Add stock' })).toBeFocused();
    await audit(page, theme + ' holdings actions', true);
    await page.getByRole('button', { name: 'Import CSV' }).click();
    const importDialog = page.getByRole('dialog', { name: 'Import Indian stocks' });
    await importDialog.getByRole('combobox', { name: 'Portfolio' }).click();
    const importPortfolio = page.getByRole('option', { name: 'Me', exact: true });
    await importPortfolio.click();
    await expect(importPortfolio).toBeHidden();
    await importDialog.getByLabel('Holdings CSV').setInputFiles({
      name: 'holdings.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Instrument,Qty.,Avg. cost,Invested\nSMPL,2,50,100'),
    });
    await expect(importDialog.getByRole('status')).toHaveText('1 holding ready to import.');
    await expect(importDialog.getByRole('checkbox', { name: 'Import SMPL' })).toBeChecked();
    await audit(page, `${theme} /stocks import dialog`);
    await cancelAndDiscard(importDialog);

    // Trades: the list with its totals, both dialogs, then XIRR and a share warning on Holdings.
    const stockTabs = page.getByRole('tablist', { name: 'Indian stocks' });
    await stockTabs.getByRole('tab', { name: 'Trades' }).click();
    await expect(page.getByText('E2EA11YT').first()).toBeVisible();
    await audit(page, `${theme} /stocks trades`);
    await page.getByRole('button', { name: 'Trade actions' }).click();
    await page.getByRole('button', { name: 'Add trade' }).click();
    const tradeDialog = page.getByRole('dialog', { name: 'Add trade' });
    await tradeDialog.getByRole('button', { name: 'Save' }).click();
    await expect(tradeDialog.getByText('Enter the symbol.')).toBeVisible();
    await audit(page, `${theme} /stocks add trade`);
    await tradeDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(tradeDialog).toBeHidden();
    await page.getByRole('button', { name: 'Trade actions' }).click();
    await page.getByRole('button', { name: 'Map symbols' }).click();
    const symbolMap = page.getByRole('dialog', { name: 'Map symbols' });
    await expect(symbolMap).toBeVisible();
    await audit(page, `${theme} /stocks symbol mappings`);
    await symbolMap.getByRole('button', { name: 'Add mapping' }).click();
    const mapForm = page.getByRole('dialog', { name: 'Add mapping' });
    await mapForm.getByRole('button', { name: 'Save' }).click();
    await expect(mapForm.getByText('Enter the symbol.').first()).toBeVisible();
    await audit(page, `${theme} /stocks add symbol mapping`);
    await mapForm.getByRole('button', { name: 'Cancel' }).click();
    await symbolMap.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(symbolMap).toBeHidden();
    await page.getByRole('button', { name: 'Trade actions' }).click();
    await page.getByRole('button', { name: 'Import trades CSV' }).click();
    const tradeImport = page.getByRole('dialog', { name: 'Import trades' });
    await tradeImport.getByLabel('Trades CSV').setInputFiles({
      name: 'trades.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'segment,tradingsymbol,quantity,price,order_execution_time,trade_type\n' +
          'EQ,SMPL,2,50,03-10-2024,buy\nFO,SMPL,2,50,03-10-2024,buy',
      ),
    });
    await expect(tradeImport.getByRole('status')).toHaveText('1 trade ready to import.');
    await audit(page, `${theme} /stocks import trades`);
    await cancelAndDiscard(tradeImport);
    await stockTabs.getByRole('tab', { name: 'Sold' }).click();
    await expect(page.getByText('E2EA11YT').first()).toBeVisible();
    await audit(page, `${theme} /stocks sold`);
    await stockTabs.getByRole('tab', { name: 'Holdings' }).click();
    await expect(page.getByLabel(/Trades add up to/).first()).toBeVisible();
    await audit(page, `${theme} /stocks share warning`);

    // Sync from Kite: the dialog, then a failed callback.
    // A stored last sync shows below the toolbar and in the dialog.
    const owner = await ensureUser(HOLDINGS_EMAIL);
    await adminDelete('settings', { owner_id: `eq.${owner}`, key: 'eq.stock_sync' });
    const [mePortfolio] = await adminSelect('portfolios', {
      owner_id: `eq.${owner}`,
      name: 'eq.Me',
    });
    await adminDelete('kite_accounts', { owner_id: `eq.${owner}` });
    await adminDelete('cams_investors', { owner_id: `eq.${owner}` });
    await connectPortfolios(owner, [String(mePortfolio['id'])]);
    await adminInsert('settings', [
      {
        owner_id: owner,
        key: 'stock_sync',
        value: {
          [String(mePortfolio['id'])]: {
            at: '2026-12-22T04:45:00.000Z',
            portfolioId: mePortfolio['id'],
            holdings: 1,
            deleted: 0,
          },
        },
      },
    ]);
    await page.reload();
    await choosePortfolio(page, 'Me');
    await expect(
      page.locator('app-stat-card time[datetime="2026-12-22T04:45:00.000Z"]'),
    ).toBeVisible();
    await audit(page, `${theme} /stocks last Kite sync`);
    await choosePortfolio(page, 'All');
    await actions.click();
    await page.getByRole('button', { name: 'Sync from Kite' }).click();
    const kiteDialog = page.getByRole('dialog', { name: 'Sync from Kite' });
    await expect(kiteDialog.getByRole('combobox', { name: 'Portfolio' })).toHaveText('Me');
    await audit(page, `${theme} /stocks Kite sync dialog`);
    await kiteDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(kiteDialog).toBeHidden();
    await page.goto('/stocks/kite-callback?status=cancelled');
    await expect(page.getByRole('alert')).toContainText('cancelled');
    await audit(page, `${theme} /stocks/kite-callback error`);
  });

  test(`accessibility: CAMS sync dialogs pass WCAG 2.1 AA checks (${theme})`, async ({ page }) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    const owner = await ensureUser(HOLDINGS_EMAIL);
    await adminDelete('settings', { owner_id: `eq.${owner}`, key: 'eq.mf_sync' });
    const [mePortfolio] = await adminSelect('portfolios', {
      owner_id: `eq.${owner}`,
      name: 'eq.Me',
    });
    const [wife] = await adminSelect('portfolios', { owner_id: `eq.${owner}`, name: 'eq.Wife' });
    // Sync from CAMS: a ready and a failed statement, the start dialog and the review.
    await adminDelete('kite_accounts', { owner_id: `eq.${owner}` });
    await adminDelete('cams_investors', { owner_id: `eq.${owner}` });
    await connectPortfolios(owner, [String(mePortfolio['id']), String(wife['id'])]);
    await adminDelete('cams_syncs', { owner_id: `eq.${owner}` });
    await adminInsert('settings', [
      {
        owner_id: owner,
        key: 'mf_sync',
        value: {
          [String(mePortfolio['id'])]: {
            at: '2026-12-01T04:45:00.000Z',
            portfolioId: mePortfolio['id'],
          },
        },
      },
    ]);
    const camsRow = {
      owner_id: owner,
      portfolio_id: mePortfolio['id'],
      from_date: '2025-01-01',
      to_date: '2026-12-01',
      started_at: '2026-12-01T04:45:00.000Z',
    };
    const camsFund = {
      scheme_code: 'e2e-a11y-cams',
      scheme_name: 'E2E Accessible CAMS Fund',
      folio: 'E2E/1',
      units: '12.5',
      invested: '1500',
      current_units: null,
      current_invested: null,
    };
    await adminInsert('cams_syncs', [
      {
        ...camsRow,
        status: 'ready',
        message: null,
        preview: { transactions: [], holdings: [camsFund] },
      },
      {
        ...camsRow,
        portfolio_id: wife['id'],
        status: 'failed',
        message: 'CAMS refused it.',
        preview: null,
      },
    ]);
    await page.goto('/mutual-funds');
    await choosePortfolio(page, 'Wife');
    await expect(page.getByText('The CAMS sync failed', { exact: true })).toBeVisible();
    await audit(page, `${theme} /mutual-funds CAMS failed`);
    await choosePortfolio(page, 'Me');
    await expect(page.locator('app-stat-card app-synced-chip')).toBeVisible();
    await expect(page.getByText('Statement ready', { exact: true })).toBeVisible();
    await audit(page, `${theme} /mutual-funds CAMS status`);
    await adminDelete('cams_syncs', { owner_id: `eq.${owner}`, portfolio_id: `eq.${wife['id']}` });
    await adminInsert('cams_syncs', [
      {
        ...camsRow,
        portfolio_id: wife['id'],
        status: 'waiting',
        requested_at: camsRow.started_at,
      },
    ]);
    await choosePortfolio(page, 'All');
    await page.reload();
    await page.getByRole('button', { name: 'Holdings actions' }).click();
    await page.getByRole('button', { name: 'Sync from CAMS' }).click();
    const camsDialog = page.getByRole('dialog', { name: 'Sync from CAMS' });
    await camsDialog.getByRole('button', { name: 'Look for the email' }).click();
    await expect(camsDialog.getByRole('alert')).toContainText('Choose a portfolio.');
    await audit(page, `${theme} /mutual-funds CAMS sync dialog`);
    await chooseOption(camsDialog.getByRole('combobox', { name: 'Portfolio' }), 'Wife');
    await expect(camsDialog.getByLabel('Request a new statement instead')).toBeVisible();
    await audit(page, `${theme} /mutual-funds CAMS awaited dialog`);
    await camsDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(camsDialog).toBeHidden();
    await choosePortfolio(page, 'Me');
    await page.getByRole('button', { name: 'Review import' }).click();
    const camsReview = page.getByRole('dialog', { name: 'Import mutual funds' });
    await expect(camsReview).toContainText('E2E Accessible CAMS Fund');
    await audit(page, `${theme} /mutual-funds CAMS review`);
    await camsReview.getByRole('button', { name: 'Cancel' }).click();
    await expect(camsReview).toBeHidden();
    await choosePortfolio(page, 'All');
  });

  test(`accessibility: PF and PPF dialogs pass WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }, testInfo) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    // The PF dialog, with its type switch and month pickers.
    await page.goto('/pf');
    await page.getByRole('button', { name: /^Actions for E2E Tech/ }).click();
    const wageAction = page.getByRole('button', { name: 'Add wage' });
    await expect(wageAction).toBeFocused();
    await audit(page, `${theme} /pf company actions`);
    await wageAction.click();
    const pfDialog = page.getByRole('dialog', { name: 'Add PF month' });
    await expect(pfDialog).toBeVisible();
    await expect(pfDialog.locator(':focus')).toHaveCount(1);
    await audit(page, `${theme} /pf dialog`);
    // The shared date picker (app-date-input), open
    const transactionDate = pfDialog.getByLabel('Transaction date');
    await transactionDate.focus();
    await expect(transactionDate).toHaveAttribute('aria-expanded', 'false');
    await transactionDate.press('ArrowDown');
    await expect(page.locator('.p-datepicker-panel')).toBeVisible();
    await audit(page, `${theme} date picker`, true);
    const canHover = !isMobile(testInfo);
    await auditTextButton(page, '.p-datepicker-today-button', 'Today', canHover);
    await auditTextButton(page, '.p-datepicker-clear-button', 'Clear', canHover);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Cancel' }).click();

    // Company details are managed separately from passbook entries.
    await page.getByRole('button', { name: 'PF actions' }).click();
    await page.getByRole('button', { name: 'Add company', exact: true }).click();
    const companyDialog = page.getByRole('dialog', { name: 'Add company' });
    await expect(companyDialog).toBeVisible();
    await audit(page, `${theme} /pf company dialog`);
    await companyDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(companyDialog).toBeHidden();

    // The PPF dialog, with its type switch.
    await page.goto('/ppf');
    await page.getByRole('button', { name: 'PPF actions' }).click();
    await audit(page, `${theme} PPF actions`, true);
    await screenshot(page, `ppf-actions-${theme}`, testInfo.project.name);
    await page.getByRole('button', { name: 'Add investment', exact: true }).click();
    const ppfDialog = page.getByRole('dialog', { name: 'Add PPF investment' });
    await expect(ppfDialog).toBeVisible();
    await audit(page, `${theme} /ppf dialog`);
    await ppfDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(ppfDialog).toBeHidden();
  });

  test(`accessibility: dividend dialogs pass WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }, testInfo) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    // The dividends tabs past the first, then the dialog for a US stock (dollars, rate hint).
    await page.goto('/dividends');
    for (const name of ['By stock', 'Entries']) {
      await page.getByRole('tab', { name }).click();
      await expect(page.getByRole('tab', { name })).toHaveAttribute('aria-selected', 'true');
      await audit(page, `${theme} /dividends ${name}`);
    }
    const filters = reportFilters(page);
    await filters.open('Stock');
    await expect(filters.sheet.getByRole('radio', { name: 'All stocks' })).toBeChecked();
    await audit(page, theme + ' /dividends filters', true);
    await filters.sheet.getByRole('radio', { name: 'E2EDIVUS' }).check();
    await filters.sheet.getByRole('button', { name: 'Market', exact: true }).click();
    await filters.sheet.getByRole('radio', { name: 'US', exact: true }).check();
    await filters.sheet.getByRole('button', { name: 'Sort By' }).click();
    await filters.sheet.getByRole('radio', { name: 'Received', exact: true }).check();
    await screenshot(page, 'filter-sheet-' + theme, testInfo.project.name);
    await audit(page, theme + ' /dividends sort', true);
    await page.keyboard.press('Escape');
    await expect(filters.sheet).toBeHidden();
    await expect(filters.trigger).toBeFocused();
    await page.getByRole('button', { name: 'Dividend actions' }).click();
    await page.getByRole('button', { name: 'Add dividend' }).click();
    const dividendDialog = page.getByRole('dialog', { name: 'Add dividend' });
    await expect(dividendDialog).toBeVisible();
    await dividendDialog.getByRole('button', { name: 'US' }).click();
    await dividendDialog.getByLabel('Amount ($)').fill('20');
    await expect(
      dividendDialog.getByRole('button', { name: /^Use ₹.* at today's rate$/ }),
    ).toBeVisible();
    await audit(page, `${theme} /dividends dialog`);
    await screenshot(page, `dividend-amount-hint-${theme}`, testInfo.project.name);
    await dividendDialog.getByRole('button', { name: /^Use ₹/ }).click();
    await expect(dividendDialog.getByLabel('Amount (₹)')).toHaveValue('1700');
    await expect(dividendDialog.getByRole('button', { name: /^Use ₹/ })).toBeHidden();
    await dividendDialog.getByRole('combobox', { name: 'Symbol' }).fill('E2E');
    await expect(page.getByRole('option', { name: 'E2EDIVUS' })).toBeVisible();
    await audit(page, `${theme} /dividends symbol suggestions`);
    await page.keyboard.press('Escape');
    await cancelAndDiscard(dividendDialog);

    await page.getByRole('button', { name: 'Dividend actions' }).click();
    await page.getByRole('button', { name: 'Import CSV' }).click();
    const dividendImport = page.getByRole('dialog', { name: 'Import dividends' });
    await dividendImport.getByLabel('Dividends CSV').setInputFiles({
      name: 'dividends.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Symbol,Ex-date,Qty,Dividend per share,Total dividend\n' +
          `SMPL,2026-06-11,10,5,50\nE2EDIVA,${today},10,150,1500`,
      ),
    });
    await dividendImport.getByRole('combobox', { name: 'Portfolio' }).click();
    const dividendPortfolio = page.getByRole('option', { name: 'Me', exact: true });
    await dividendPortfolio.click();
    await expect(dividendPortfolio).toBeHidden();
    await expect(
      dividendImport.getByRole('checkbox', { name: /^Import E2EDIVA/ }),
    ).not.toBeChecked();
    await audit(page, `${theme} /dividends import dialog`);
    await dividendImport.getByLabel('Dividends CSV').setInputFiles({
      name: 'indmoney.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(
        'Name,Symbol,Date,Exchange Rate,USD Amount,INR Amount,USD Amount after Tax,INR Amount after Tax\n' +
          'Sample Networks,SMPL,2026-06-11,85,10,850,7.5,637.5',
      ),
    });
    await expect(dividendImport.getByText('Totals and Schedule FA use')).toBeVisible();
    await audit(page, `${theme} /dividends INDmoney import`);
    await cancelAndDiscard(dividendImport);
  });

  test(`accessibility: equity and NPS dialogs pass WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    await page.goto('/rsu-esop');
    await page.getByLabel(/^Details for E2E 2025/).click();
    await expect(page.getByText('Voluntarily sold', { exact: true }).last()).toBeVisible();
    await audit(page, `${theme} RSU/ESOP grant details`);
    await expectNoHorizontalScroll(page);
    await page.getByRole('button', { name: 'Equity actions' }).click();
    const addGrant = page.getByRole('button', { name: 'Add grant', exact: true });
    await addGrant.focus();
    await addGrant.press('Enter');
    const grantDialog = page.getByRole('dialog', { name: 'Add grant' });
    await audit(page, 'RSU/ESOP grant');
    await grantDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'Equity actions' })).toBeFocused();
    await page.getByRole('tab', { name: 'Sales', exact: true }).click();
    await page.getByRole('button', { name: 'Equity actions' }).click();
    await page.getByRole('button', { name: 'Record sale' }).click();
    const saleDialog = page.getByRole('dialog', { name: 'Add sale' });
    await audit(page, 'RSU/ESOP sale');
    await saleDialog.getByRole('button', { name: 'Cancel' }).click();

    await page.goto('/espp');
    await page.getByRole('button', { name: 'ESPP actions' }).click();
    const addWallet = page.getByRole('button', { name: 'Add wallet', exact: true });
    await addWallet.focus();
    await addWallet.press('Enter');
    const walletDialog = page.getByRole('dialog', { name: 'Add ESPP wallet' });
    await expect(walletDialog).toBeVisible();
    await audit(page, `${theme} employee stock purchase wallet dialog`);
    await walletDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('button', { name: 'ESPP actions' })).toBeFocused();

    // The NPS dialogs: a contribution (with its Self/Employer switch) and Update units.
    await page.goto('/nps');
    await page.getByRole('button', { name: 'NPS actions' }).click();
    await page.getByRole('button', { name: 'Add contribution', exact: true }).click();
    const npsDialog = page.getByRole('dialog', { name: 'Add contribution' });
    await expect(npsDialog).toBeVisible();
    await audit(page, `${theme} /nps contribution dialog`);
    await npsDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(npsDialog).toBeHidden();
    await page.getByRole('button', { name: 'Update units of E2E PRAN' }).click();
    const unitsDialog = page.getByRole('dialog', { name: 'Update units · E2E PRAN' });
    await expect(unitsDialog).toBeVisible();
    await audit(page, `${theme} /nps units dialog`);
    await unitsDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(unitsDialog).toBeHidden();
  });

  test(`accessibility: FD and insurance dialogs pass WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }, testInfo) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    const canHover = !isMobile(testInfo);
    // The FD dialog, filled in so the maturity preview is audited too.
    await page.goto('/fd');
    await page.getByRole('button', { name: 'Edit E2E Bank' }).click();
    const fdDialog = page.getByRole('dialog', { name: 'Edit FD' });
    await expect(fdDialog.getByText(/Matures with/)).toBeVisible();
    await audit(page, `${theme} /fd dialog`);
    await auditTextButton(page, 'button.p-button-text.p-button-danger', 'Delete', canHover);
    await fdDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(fdDialog).toBeHidden();

    // The longest insurance form (a savings policy) and the Ended tab.
    await page.goto('/insurance');
    await page.getByRole('button', { name: 'Edit E2E Life' }).click();
    const policyDialog = page.getByRole('dialog', { name: 'Edit policy' });
    await expect(policyDialog.getByLabel('Expected maturity amount (₹, optional)')).toBeVisible();
    await audit(page, `${theme} /insurance dialog`);
    await policyDialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(policyDialog).toBeHidden();
    // Paying its premium, its payments, and the form that fills in past ones.
    await page.getByRole('button', { name: 'Mark paid: E2E Life' }).click();
    const markPaid = page.getByRole('dialog', { name: 'Mark paid: E2E Life' });
    await expect(markPaid.getByLabel('Paid on')).toBeVisible();
    await audit(page, `${theme} /insurance mark paid`);
    await markPaid.getByRole('button', { name: 'Cancel' }).click();
    await expect(markPaid).toBeHidden();
    await page.getByRole('button', { name: 'Payments of E2E Life' }).click();
    const paymentList = page.getByRole('dialog', { name: 'Payments: E2E Life' });
    await expect(paymentList.getByRole('button', { name: /^Edit payment of/ })).toHaveCount(1);
    await audit(page, `${theme} /insurance payments`);
    await paymentList.getByRole('button', { name: 'Add payment' }).click();
    const addPayment = page.getByRole('dialog', { name: 'Add payment' });
    await expect(addPayment.getByLabel('Premium due')).toBeVisible();
    await audit(page, `${theme} /insurance add payment`);
    await addPayment.getByRole('button', { name: 'Cancel' }).click();
    await expect(addPayment).toBeHidden();
    await paymentList.getByRole('button', { name: 'Add past premiums' }).click();
    const pastPremiums = page.getByRole('dialog', { name: 'Add past premiums' });
    await expect(pastPremiums.getByRole('checkbox').first()).toBeVisible();
    await audit(page, `${theme} /insurance past premiums`);
    await pastPremiums.getByRole('button', { name: 'Cancel' }).click();
    await paymentList.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(paymentList).toBeHidden();
    await page.getByRole('tab', { name: 'Ended' }).click();
    await expect(page.getByRole('button', { name: 'Edit E2E Done' })).toBeVisible();
    await audit(page, `${theme} /insurance ended`);
  });

  test(`accessibility: expense tabs and dialogs pass WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }, testInfo) => {
    await prepare(page, theme);
    await useHoldingsSession(page);
    await page.goto('/expenses');

    for (const tab of ['Entries', 'Recurring', 'Year']) {
      await page.getByRole('tab', { name: tab }).click();
      await expect(page.getByRole('tabpanel', { name: tab })).toContainText('E2E Rent');
      await checkTypography(page, `/expenses ${tab}`, testInfo);
      await audit(page, `${theme} /expenses ${tab}`);
    }
    for (const [item, name] of [
      ['Add expense', 'Add expense'],
      ['Add recurring', 'Add recurring item'],
      ['Categories and budgets', 'Categories and budgets'],
    ]) {
      await page.getByRole('button', { name: 'Expense actions' }).click();
      await page.getByRole('button', { name: item, exact: true }).click();
      const dialog = page.getByRole('dialog', { name });
      await expect(dialog).toBeVisible();
      await audit(page, `${theme} /expenses ${name}`);
      if (item !== 'Categories and budgets') {
        await dialog.getByRole('button', { name: 'Cancel' }).click();
        await expect(dialog).toBeHidden();
      }
    }
    await page.getByRole('button', { name: 'Edit category E2E Food' }).click();
    await expect(page.getByRole('dialog', { name: 'Edit category' })).toBeVisible();
    await audit(page, `${theme} /expenses category`);
  });

  test(`accessibility: keyboard-opened dialogs pass WCAG 2.1 AA checks (${theme})`, async ({
    page,
  }) => {
    await prepare(page, theme);
    await useHoldingsSession(page);

    // An edit dialog, opened and closed from the keyboard; focus returns to its button.
    await page.goto('/mutual-funds');
    const actions = page.getByRole('button', { name: 'Holdings actions' });
    const add = page.getByRole('button', { name: 'Add fund' });
    await actions.press('Enter');
    await expect(add).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Add fund' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator(':focus')).toHaveCount(1);
    await audit(page, `${theme} add-fund dialog`);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(actions).toBeFocused();
  });
}
