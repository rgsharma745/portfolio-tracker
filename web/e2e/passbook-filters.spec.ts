import { reportFilters } from './support/report-filters';
import {
  test,
  expect,
  adminInsert,
  choosePortfolio,
  ensureUser,
  expectNoHorizontalScroll,
  HOLDINGS_EMAIL,
  previewScreenshots,
  isMobile,
  designPx,
  seedPortfolios,
  useHoldingsSession,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

for (const feature of ['pf', 'ppf'] as const) {
  test(`${feature.toUpperCase()} passbook filters search at six choices, including All`, async ({
    page,
  }, testInfo) => {
    const owner_id = await ensureUser(HOLDINGS_EMAIL);
    const ids = await seedPortfolios(owner_id, ['Me', 'Family']);
    const pf = feature === 'pf';
    const field = pf ? 'Company' : 'Account';
    const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'];
    await adminInsert(
      pf ? 'pf_entries' : 'ppf_entries',
      names.map((name, i) => {
        const date = `${2019 + i}-06-01`;
        const base = { owner_id, portfolio_id: i === 4 ? ids['Family'] : ids['Me'] };
        return pf
          ? {
              ...base,
              company: name === 'Charlie' ? 'Charlie Sample Technology Services Limited' : name,
              transaction_date: date,
              contribution_type: 'monthly',
              wage_month: 'May',
              wage_year: 2019 + i,
              employee_amount: 100,
              employer_amount: 100,
              pension_amount: 0,
            }
          : { ...base, account: name, entry_date: date, entry_type: 'investment', amount: 500 };
      }),
    );
    await useHoldingsSession(page);
    await page.goto('/' + feature);
    await expect(page.getByRole('tab', { name: 'Passbook' })).toBeVisible();
    if (pf && !isMobile(testInfo)) {
      const header = page.getByRole('button', { name: 'Company', exact: true });
      const companies = page.locator('tbody .detail-link');
      await expect(companies).toHaveCount(names.length);
      const table = page.getByRole('table', { name: 'PF by company' });
      const companyShare = await table.evaluate(
        (table) =>
          table.querySelector('th')!.getBoundingClientRect().width /
          table.getBoundingClientRect().width,
      );
      expect(companyShare).toBeLessThanOrEqual(0.22);
      // Pension and Last wage face each other. Keep the gap through the totals row.
      for (const section of ['thead', 'tbody', 'tfoot']) {
        const wage = table
          .locator(section + ' tr')
          .first()
          .locator(':scope > :nth-child(4)');
        await expect(wage).toHaveCSS('padding-inline-start', `${designPx(testInfo, 26)}px`);
      }
      const start = await header.evaluate((el) => el.getBoundingClientRect().left);
      for (const company of await companies.all()) {
        const { lines, arrow } = await company.evaluate((el) => {
          const range = document.createRange();
          range.selectNodeContents(el.firstChild!);
          const { left, top, height } = el.querySelector('i')!.getBoundingClientRect();
          return {
            lines: [...range.getClientRects()].map(({ left, right, top, bottom }) => ({
              left,
              right,
              top,
              bottom,
            })),
            arrow: { left, top, height },
          };
        });
        expect(lines.length).toBeGreaterThan(0);
        for (const line of lines) expect(line.left).toBeCloseTo(start, 0);
        const last = lines.at(-1)!;
        expect(arrow.left).toBeCloseTo(last.right, 0);
        expect(arrow.top + arrow.height / 2).toBeGreaterThan(last.top);
        expect(arrow.top + arrow.height / 2).toBeLessThan(last.bottom);
      }
    }
    if (pf && isMobile(testInfo)) {
      const card = page.getByTestId('pf-company-Charlie Sample Technology Services Limited');
      await expect(card).toBeVisible();
      const fields = card.locator('.company-details > span');
      await expect(fields).toHaveCount(4);
      const [balance, pension, wage, tenure] = await fields.evaluateAll((els) =>
        els.map((el) => {
          const { top, left } = el.getBoundingClientRect();
          return { top, left };
        }),
      );
      expect(balance.top).toBe(pension.top);
      expect(wage.top).toBe(tenure.top);
      expect(wage.left).toBe(balance.left);
      expect(tenure.left).toBe(pension.left);
      await card.screenshot({ path: `test-results/screens/company-${testInfo.project.name}.png` });
    }
    await previewScreenshots(page, feature + '-summary', testInfo.project.name);
    await page.getByRole('tab', { name: 'Passbook' }).click();
    await previewScreenshots(page, feature + '-entries', testInfo.project.name);
    const filters = reportFilters(page);
    await choosePortfolio(page, 'Me');
    for (const name of [field, 'Financial year']) {
      await filters.open(name);
      await expect(filters.options).toHaveCount(5);
      await expect(page.getByRole('searchbox')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(filters.options).toHaveCount(0);
    }
    await choosePortfolio(page, 'All');
    for (const [name, query] of [
      [field, 'rAv'],
      ['Financial year', '2020'],
    ]) {
      await filters.open(name);
      const search = page.getByRole('searchbox', { name: 'Search ' + name + ' options' });
      await expectNoHorizontalScroll(page);
      await search.fill('missing');
      await expect(page.getByText('No matching options')).toBeVisible();
      await search.fill(query);
      const match = filters.options;
      await expect(match).toHaveCount(1);
      await match.click();
      await filters.apply();
      await expect(search).toBeHidden();
      await filters.open(name);
      await expect(filters.sheet.getByRole('radio', { checked: true })).toHaveAccessibleName(
        name === field ? /Bravo/ : /2020/,
      );
      await expect(search).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(search).toBeHidden();
    }
    const passbook = page.getByRole('tabpanel', { name: 'Passbook' });
    await expect(passbook).toContainText('Bravo');
    await expect(passbook).not.toContainText('Alpha');
    await filters.clear();
    await expect(passbook).toContainText('Alpha');
    const picker = page.getByRole('combobox', { name: 'Sort by' });
    if (isMobile(testInfo)) {
      await filters.sort(field, 'Descending');
      await expect(passbook.locator('li').first()).toContainText('Echo');
    } else {
      await expect(picker).toHaveCount(0);
      const sort = passbook.getByRole('button', { name: field, exact: true });
      await sort.click();
      await sort.click();
      await expect(passbook.locator('tbody tr').first()).toContainText('Echo');
    }
    await page.getByRole('tab', { name: pf ? 'Companies' : 'Yearly balances' }).click();
    await page
      .getByRole('button', { name: pf ? 'Open passbook for Bravo' : /^Open passbook for FY 2020/ })
      .click();
    await expect(passbook).toContainText('Bravo');
    await expect(passbook).not.toContainText('Alpha');
    await filters.clear();
    await expect(passbook).toContainText('Alpha');
    await expect(
      page.getByRole('button', {
        name: pf ? 'Sort by Credited, descending' : 'Sort by Date, descending',
      }),
    ).toBeVisible();
    await expect(filters.trigger).toHaveAccessibleName('Filter');
    await expectNoHorizontalScroll(page);
  });
}
