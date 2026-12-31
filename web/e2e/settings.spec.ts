import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import {
  expect,
  test,
  SETTINGS_EMAIL,
  exclusive,
  adminDelete,
  adminInsert,
  adminUpsert,
  chooseOption,
  choosePortfolio,
  ensureUser,
  expectNoHorizontalScroll,
  seedPortfolios,
  signInWithMagicLink,
  isMobile,
  animationsDone,
  openSettings,
} from './support/fixtures';

// A dedicated user: these tests add, rename and delete portfolios.
test.use({ storageState: { cookies: [], origins: [] } });

/**
 * For tests that rewrite rows every user shares (job_runs, job_triggers, and market rows
 * they delete): one at a time across workers, so the same test in another project cannot
 * clear them halfway through.
 */
const sharedRowsTest = test.extend<{ sharedRows: void }>({
  sharedRows: [
    // eslint-disable-next-line no-empty-pattern -- Playwright fixtures must destructure.
    async ({}, use) => exclusive('settings-shared-rows', () => use()),
    { auto: true },
  ],
});

const portfolioNames = (page: Page) =>
  page.locator('app-portfolios-section li.row .name > span:first-child');

test('manage portfolios: add, rename, reorder, deactivate, delete', async ({ page }, testInfo) => {
  await seedPortfolios(await ensureUser(SETTINGS_EMAIL), ['Me', 'Wife']);
  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);
  await expect(portfolioNames(page)).toHaveText(['Me', 'Wife']);
  await expectNoHorizontalScroll(page);

  // Add
  await page.getByLabel('New portfolio name').fill('Kids');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(portfolioNames(page)).toHaveText(['Me', 'Wife', 'Kids']);
  const added = page.getByRole('alert').filter({ hasText: 'Portfolio added' });
  await expect(added).toBeVisible();
  await added.getByRole('button', { name: 'Close' }).click();
  await expect(added).toBeHidden();

  // Duplicate names are explained, not silently rejected
  await page.getByLabel('New portfolio name').fill('Me');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('A portfolio with this name already exists.')).toBeVisible();
  await expect(added).toBeHidden();

  // Edit the name and the tax slab
  await page.getByRole('button', { name: 'Edit Kids' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit portfolio' });
  const name = edit.getByLabel('Name');
  await name.fill(' ');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('Enter a name.')).toBeVisible();
  await name.fill('Me');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('A portfolio with this name already exists.')).toBeVisible();
  await name.fill('Children');
  await chooseOption(edit.getByRole('combobox', { name: 'Income tax slab' }), '30%');
  await expectNoHorizontalScroll(page);
  await animationsDone(page);
  await page.screenshot({
    path: `test-results/screens/portfolio-edit-${testInfo.project.name}.png`,
  });
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(portfolioNames(page)).toHaveText(['Me', 'Wife', 'Children']);
  await expect(page.getByRole('alert').filter({ hasText: 'Portfolio saved' })).toBeVisible();
  await expect(page.getByTestId('portfolio-Children')).toContainText('30% slab');
  await expect(page.getByTestId('portfolio-Me')).not.toContainText('slab');
  const slabContrast = await new AxeBuilder({ page }).include('app-portfolios-section').analyze();
  expect(slabContrast.violations.map((violation) => violation.id)).toEqual([]);
  await page.screenshot({
    path: `test-results/screens/portfolio-list-${testInfo.project.name}.png`,
  });

  // Reorder
  await page.getByRole('button', { name: 'Move Children up' }).click();
  await expect(portfolioNames(page)).toHaveText(['Me', 'Children', 'Wife']);
  await expect(page.getByRole('button', { name: 'Move Me up' })).toBeDisabled();

  // Deactivate: tagged, and gone from the switcher
  await choosePortfolio(page, 'Wife');
  await page.getByRole('switch', { name: 'Wife active' }).click();
  await expect(page.getByTestId('portfolio-Wife').getByText('Inactive')).toBeVisible();
  await page.getByRole('button', { name: /^Change portfolio:/ }).click();
  const sheet = page.getByRole('dialog', { name: 'Choose portfolio' });
  const options = sheet.getByRole('group', { name: 'Portfolio', exact: true });
  await expect(options.getByRole('button')).toHaveText(['All', 'Me', 'Children']);
  await expect(options.getByRole('button', { name: 'All', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();

  // Delete needs the name typed exactly
  await page.getByRole('button', { name: 'Delete Children' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete Children?' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('0 mutual fund holdings')).toBeVisible();
  if (isMobile(testInfo)) {
    // Polls because the dialog scales in when it opens.
    await expect
      .poll(async () => (await dialog.boundingBox())?.width, {
        message: 'dialog is a full-screen sheet on mobile',
      })
      .toBe(page.viewportSize()?.width);
  }
  const confirm = dialog.getByRole('button', { name: 'Delete permanently' });
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/Type Children to confirm/).fill('children');
  await expect(confirm).toBeDisabled();
  await dialog.getByLabel(/Type Children to confirm/).fill('Children');
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(portfolioNames(page)).toHaveText(['Me', 'Wife']);
  await expect(page.getByRole('alert').filter({ hasText: 'Portfolio deleted' })).toBeVisible();
});

sharedRowsTest('data check lists what cannot be valued', async ({ page }) => {
  const ownerId = await ensureUser(SETTINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me', 'Old'], ['Old']);
  const me = ids['Me'];
  await adminDelete('job_runs', { job: 'eq.fetch_nav' });
  await adminUpsert('mf_nav_latest', [{ scheme_code: 'e2e-100', nav: 10, nav_date: '2026-11-03' }]);
  await adminInsert('job_runs', [
    { job: 'fetch_nav', status: 'success', message: '{"unmatched":["e2e-404"]}' },
  ]);
  await adminInsert('mf_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: me,
      scheme_name: 'Priced Fund',
      units: 1,
      scheme_code: 'e2e-100',
    },
    {
      owner_id: ownerId,
      portfolio_id: me,
      scheme_name: 'Codeless Fund',
      units: 1,
      scheme_code: null,
    },
    {
      owner_id: ownerId,
      portfolio_id: me,
      scheme_name: 'Typo Fund',
      units: 1,
      scheme_code: 'e2e-404',
    },
    {
      owner_id: ownerId,
      portfolio_id: me,
      scheme_name: 'New Fund',
      units: 1,
      scheme_code: 'e2e-200',
    },
    {
      owner_id: ownerId,
      portfolio_id: me,
      scheme_name: 'Closed Fund',
      units: 0,
      scheme_code: null,
    },
    {
      owner_id: ownerId,
      portfolio_id: ids['Old'],
      scheme_name: 'Ignored',
      units: 1,
      scheme_code: null,
    },
  ]);
  await adminInsert('stock_holdings', [
    { owner_id: ownerId, portfolio_id: me, symbol: 'E2EUNPRICED', market: 'IN' },
  ]);
  await adminInsert('credit_cards', [
    { owner_id: ownerId, portfolio_id: me, name: 'Dayless Card', bill_day: 14 },
  ]);

  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);

  const group = (kind: string) => page.getByTestId(`check-${kind}`);
  await expect(group('mf_no_code')).toContainText('Codeless Fund');
  await expect(group('mf_no_code')).not.toContainText('Ignored');
  await expect(group('mf_no_code')).not.toContainText('Closed Fund');
  await expect(group('mf_code_not_found')).toContainText('Typo Fund');
  await expect(group('mf_no_nav')).toContainText('New Fund');
  await expect(group('stock_no_price')).toContainText('E2EUNPRICED');
  await expect(group('card_missing_days')).toContainText('No due day');
  await expect(page.getByText('Priced Fund')).toHaveCount(0);
  await expectNoHorizontalScroll(page);

  // Each item opens the editor that fixes it, and the address stays clean.
  const editors = [
    { kind: 'mf_code_not_found', item: 'Typo Fund', dialog: 'Edit fund', path: '/mutual-funds' },
    { kind: 'stock_no_price', item: 'E2EUNPRICED', dialog: 'Edit stock', path: '/stocks/india' },
    { kind: 'card_missing_days', item: 'Dayless Card', dialog: 'Edit card', path: '/cards' },
  ];
  for (const editor of editors) {
    await group(editor.kind).getByRole('link', { name: editor.item }).click();
    const dialog = page.getByRole('dialog', { name: editor.dialog });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${editor.path}$`));
    // Back closes the editor; the next one returns to Settings.
    await page.goBack();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(new RegExp(`${editor.path}$`));
    await page.goBack();
    await expect(page).toHaveURL(/\/settings$/);
  }

  // The link on a page's note lands on the section, not at the top of Settings.
  await page.goto('/mutual-funds');
  await page.getByRole('link', { name: 'Settings › Data check' }).click();
  await expect(page.getByRole('heading', { name: 'Data check' })).toBeFocused();
  await expect(page.getByRole('heading', { name: 'Data check' })).toBeInViewport();

  // Clear the problems and re-run: all good
  await seedPortfolios(ownerId, ['Me']);
  await page.getByRole('button', { name: 'Run data check again' }).click();
  await expect(page.getByText('All good: everything can be valued.')).toBeVisible();

  await adminDelete('job_runs', { job: 'eq.fetch_nav' });
  await adminDelete('mf_nav_latest', { scheme_code: 'eq.e2e-100' });
});

sharedRowsTest('sections keep their place while Settings loads', async ({ page }) => {
  const ownerId = await ensureUser(SETTINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await adminDelete('job_runs', { job: 'eq.fetch_nav' });
  await adminDelete('stock_price_latest', { symbol: 'eq.E2EHELD' });
  await adminInsert('job_runs', [
    {
      job: 'fetch_nav',
      status: 'success',
      message: '{"updated":7,"unmatched":["1"]}',
      finished_at: new Date().toISOString(),
    },
  ]);
  await adminInsert('stock_price_latest', [
    {
      market: 'IN',
      symbol: 'E2EHELD',
      close: 10,
      price_date: '2026-11-03',
      source: 'manual',
      is_manual: true,
    },
  ]);
  await adminInsert('mf_holdings', [
    { owner_id: ownerId, portfolio_id: ids['Me'], scheme_name: 'Codeless Fund', units: 1 },
  ]);
  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);
  await expect(page.getByTestId('check-mf_no_code')).toBeVisible();
  await expect(page.getByTestId('job-fetch_nav')).toContainText('7 updated');

  const buttons = ['Set manual price', 'Run now: Mutual fund NAVs', 'Turn on app lock'];
  const tops = () =>
    page.evaluate(
      (names) =>
        names.map((name) => {
          const button = [...document.querySelectorAll('button')].find(
            (b) => (b.getAttribute('aria-label') ?? b.textContent?.trim()) === name,
          );
          return button ? Math.round(button.getBoundingClientRect().top + window.scrollY) : null;
        }),
      buttons,
    );
  const loaded = await tops();
  expect(loaded).not.toContain(null);

  // Hold back everything but the portfolios, which the page itself waits for.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/rest\/v1\/(?!portfolios|settings)/, async (route) => {
    await held;
    await route.fallback();
  });
  await page.reload();
  await expect(page.getByText('Checking…')).toBeVisible();
  await expect(page.getByTestId('job-fetch_nav')).toContainText('Loading…');
  await expect.poll(tops).toEqual(loaded);
  release();
  await expect(page.getByTestId('check-mf_no_code')).toBeVisible();
  await expect(page.getByTestId('job-fetch_nav')).toContainText('7 updated');
  await expect.poll(tops).toEqual(loaded);

  await adminDelete('job_runs', { job: 'eq.fetch_nav' });
  await adminDelete('stock_price_latest', { symbol: 'eq.E2EHELD' });
});

sharedRowsTest('manual prices, job runs and data export', async ({ page }) => {
  const ownerId = await ensureUser(SETTINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  await adminDelete('stock_price_latest', { symbol: 'eq.E2EMANUAL' });
  await adminDelete('job_runs', { job: 'eq.fetch_nav' });
  await adminInsert('job_runs', [
    {
      job: 'fetch_nav',
      status: 'success',
      message: '{"updated":7,"unmatched":["1"]}',
      finished_at: new Date().toISOString(),
    },
  ]);
  await adminInsert('stock_holdings', [
    {
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      market: 'US',
      symbol: 'E2EMANUAL',
      currency: 'USD',
      quantity: 1,
      invested: 10,
    },
  ]);

  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);

  // Job runs: the NAV job's JSON message is summarised; older runs expire
  await expect(page.getByTestId('job-fetch_nav')).toContainText('7 updated, 1 not found');
  await expect(page.getByTestId('job-backup')).toContainText('No recent run');

  // Manual price: validation, then a USD price for a US stock
  const prices = page.getByRole('region', { name: 'Manual prices' });
  const market = prices.getByRole('combobox', { name: 'Market' });
  await expect(market).toHaveText('India');
  await chooseOption(market, 'US');
  await expect(market).toHaveText('US');
  await prices.getByRole('combobox', { name: 'Symbol' }).fill('E2EMANUAL');
  await prices.getByRole('button', { name: 'Set manual price' }).click();
  await expect(prices.getByText('Enter the price.')).toBeVisible();
  await prices.getByLabel('Price ($)').fill('12.5');
  await prices.getByRole('button', { name: 'Set manual price' }).click();
  const list = prices.getByRole('list', { name: 'Manual prices' });
  await expect(list).toContainText('E2EMANUAL');
  await expect(list).toContainText('$12.50');
  await expectNoHorizontalScroll(page);
  await animationsDone(page);
  const contrast = await new AxeBuilder({ page })
    .include('button[aria-label="Remove manual price for E2EMANUAL (US)"]')
    .withRules(['color-contrast'])
    .analyze();
  expect(contrast.violations.map((violation) => violation.id)).toEqual([]);

  // Export downloads a JSON file with the owner's tables
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data (JSON)' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^portfolio-export-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(readFileSync(await file.path(), 'utf8'));
  expect(data.tables.stock_holdings[0].symbol).toBe('E2EMANUAL');
  expect(Object.keys(data.tables)).toContain('card_bills');
  expect(data.tables).toMatchObject({
    espp_wallets: [],
    espp_offerings: [],
    espp_wallet_entries: [],
    espp_purchases: [],
  });

  // Remove the manual price: the row goes, so the jobs take the symbol back
  const remove = prices.getByRole('button', { name: 'Remove manual price for E2EMANUAL (US)' });
  await remove.click();
  await expect(remove).toBeHidden();
  await adminDelete('job_runs', { job: 'eq.fetch_nav' });
});

test('the data export holds every row of a table over the API limit', async ({ page }) => {
  // The API returns at most 1,000 rows per request (max_rows in supabase/config.toml)
  const ownerId = await ensureUser(SETTINGS_EMAIL);
  const ids = await seedPortfolios(ownerId, ['Me']);
  const keys = Array.from({ length: 1200 }, (_, i) => String(i).padStart(64, '0'));
  await adminInsert(
    'mf_transactions',
    keys.map((source_key) => ({
      owner_id: ownerId,
      portfolio_id: ids['Me'],
      source_key,
      scheme_name: 'E2E Export Fund',
      transaction_date: '2020-01-01',
      transaction_type: 'PURCHASE',
      description: 'Purchase',
      amount: 100,
    })),
  );

  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export all data (JSON)' }).click();
  const data = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  const exported = data.tables.mf_transactions.map((t: { source_key: string }) => t.source_key);
  expect(exported).toHaveLength(keys.length);
  expect(new Set(exported).size).toBe(keys.length);

  await adminDelete('mf_transactions', { owner_id: `eq.${ownerId}` });
});

sharedRowsTest('run NAVs and prices now from Job runs', async ({ page }) => {
  // The Worker (/api/jobs/:job) is stubbed: it would dispatch real GitHub workflows.
  await seedPortfolios(await ensureUser(SETTINGS_EMAIL), ['Me']);
  await adminDelete('job_triggers', { job: 'in.(fetch_nav,fetch_prices)' });
  const inHalfAnHour = new Date(Date.now() + 30 * 60_000).toISOString();
  const calls: string[] = [];
  await page.route('**/api/jobs/*', async (route) => {
    const url = route.request().url();
    // allHeaders(): WebKit leaves Authorization out of headers().
    const auth = (await route.request().allHeaders())['authorization'] ?? '';
    calls.push(`${route.request().method()} ${new URL(url).pathname} ${/^Bearer \S+$/.test(auth)}`);
    if (url.endsWith('/fetch_nav')) {
      await route.fulfill({
        status: 202,
        json: {
          status: 'triggered',
          nextAllowedAt: inHalfAnHour,
          runUrl: 'https://github.com/owner/repo/actions/runs/1',
        },
      });
    } else {
      await route.fulfill({
        status: 502,
        json: {
          status: 'error',
          message: 'Could not confirm that GitHub started the job.',
          nextAllowedAt: inHalfAnHour,
        },
      });
    }
  });

  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);

  const runNav = page.getByRole('button', { name: 'Run now: Mutual fund NAVs' });
  const runPrices = page.getByRole('button', { name: 'Run now: Stock prices and USD/INR' });
  await expect(runNav).toBeEnabled();
  await expect(page.getByTestId('job-snapshot').getByRole('button')).toHaveCount(0);

  // Started: locked for 30 minutes, with a link to the run
  await runNav.click();
  await expect(page.getByTestId('notice-fetch_nav')).toContainText('Started.');
  await expect(page.getByTestId('notice-fetch_nav').getByRole('link')).toHaveAttribute(
    'href',
    'https://github.com/owner/repo/actions/runs/1',
  );
  await expect(page.getByTestId('next-fetch_nav')).toContainText('Available again at');
  await expect(runNav).toBeDisabled();

  // A failed dispatch still shows when the cooldown expires.
  await runPrices.click();
  await expect(page.getByTestId('notice-fetch_prices')).toContainText('Could not confirm');
  await expect(page.getByTestId('next-fetch_prices')).toContainText('Available again at');
  await expect(runPrices).toBeDisabled();
  await expectNoHorizontalScroll(page);

  // Each call is a POST carrying the session token
  expect(calls).toEqual(['POST /api/jobs/fetch_nav true', 'POST /api/jobs/fetch_prices true']);
});
