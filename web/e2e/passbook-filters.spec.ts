import {
  test,
  expect,
  adminInsert,
  choosePortfolio,
  ensureUser,
  expectNoHorizontalScroll,
  HOLDINGS_EMAIL,
  seedPortfolios,
  signInWithMagicLink,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

for (const feature of ['pf', 'ppf'] as const) {
  test(`${feature.toUpperCase()} passbook filters search at six choices, including All`, async ({
    page,
  }) => {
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
              company: name,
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
    await signInWithMagicLink(page, HOLDINGS_EMAIL);
    await page.goto('/' + feature);
    await page.getByRole('tab', { name: 'Passbook' }).click();
    const combo = (name: string) => page.getByRole('combobox', { name, exact: true });
    await choosePortfolio(page, 'Me');
    for (const name of [field, 'Financial year']) {
      await combo(name).click();
      await expect(page.getByRole('option')).toHaveCount(5);
      await expect(page.getByRole('searchbox')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('option')).toHaveCount(0);
    }
    await choosePortfolio(page, 'All');
    for (const [name, query] of [
      [field, 'rAv'],
      ['Financial year', '2020'],
    ]) {
      await combo(name).click();
      const search = page.getByRole('searchbox', { name: 'Search ' + name + ' options' });
      await expect(search).toBeFocused();
      await expectNoHorizontalScroll(page);
      await search.fill('missing');
      await expect(page.getByText('No matching options')).toBeVisible();
      await search.fill(query);
      const match = page.getByRole('option');
      await expect(match).toHaveCount(1);
      await match.click();
      await expect(search).toBeHidden();
      await expect(combo(name)).toContainText(name === field ? 'Bravo' : '2020');
      await combo(name).click();
      await expect(search).toHaveValue('');
      await page.keyboard.press('Escape');
      await expect(search).toBeHidden();
    }
    const passbook = page.getByRole('tabpanel', { name: 'Passbook' });
    await expect(passbook).toContainText('Bravo');
    await expect(passbook).not.toContainText('Alpha');
    await expectNoHorizontalScroll(page);
  });
}
