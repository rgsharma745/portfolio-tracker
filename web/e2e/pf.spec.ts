import { reportFilters } from './support/report-filters';
import type { Page } from '@playwright/test';
import { localIsoDate } from '../src/app/core/calc/common';
import {
  adminInsert,
  animationsDone,
  expect,
  expectRequiredLabels,
  test,
  HOLDINGS_EMAIL,
  ensureUser,
  expectNoHorizontalScroll,
  isMobile,
  pickDate,
  screenshot,
  seedPortfolios,
  signInWithMagicLink,
  statCard,
} from './support/fixtures';

test.use({ storageState: { cookies: [], origins: [] } });

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A wage month relative to this one, e.g. "Oct 2026" for -1 in November 2026. */
const wageLabel = (offset: number) => {
  const now = new Date();
  const d = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  return `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
};
/** 20 August two years ago: always in an earlier financial year than any date this year. */
const oldAugust = () => `${new Date().getFullYear() - 2}-08-20`;
const fyOf = (date: string) => {
  const [year, month] = date.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  return `FY ${start}–${String((start + 1) % 100).padStart(2, '0')}`;
};

const company = (page: Page) =>
  page
    .getByTestId('pf-company-E2E Tech')
    .or(
      page
        .getByRole('table', { name: 'PF by company', includeHidden: true })
        .locator('tbody tr')
        .filter({ hasText: 'E2E Tech' }),
    );
async function companyMenu(page: Page) {
  const name = /^Actions for E2E Tech/;
  await company(page).getByRole('button', { name }).click();
  return page.getByRole('dialog', { name });
}

async function chooseCompanyAction(page: Page, name: string) {
  const menu = await companyMenu(page);
  await menu.getByRole('button', { name }).click();
}

/** A monthly row's edit button: the pencil on desktop, the whole card on mobile. */
const editButton = (page: Page, mobile: boolean, wage: string) =>
  mobile
    ? page
        .locator('button.app-ledger-card')
        .filter({ has: page.locator('.pf-entry-period', { hasText: wage }) })
        .filter({ has: page.locator('.pf-entry-company', { hasText: 'E2E Tech' }) })
    : page.getByRole('button', { name: new RegExp(`^Edit E2E Tech ${wage}`) });

test('PF: first month, next month prefilled, interest, filters, edit and delete', async ({
  page,
}, testInfo) => {
  test.slow();
  const mobile = isMobile(testInfo);
  const ownerId = await ensureUser(HOLDINGS_EMAIL);
  await seedPortfolios(ownerId, ['Me', 'Wife']); // cascades: no PF rows

  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/pf');
  await expect(page.getByRole('heading', { level: 1, name: 'Provident fund' })).toBeVisible();

  // Company details are separate from passbook entries.
  await page.getByRole('button', { name: 'Add company' }).click();
  const addCompany = page.getByRole('dialog', { name: 'Add company' });
  await addCompany.getByRole('button', { name: 'Save' }).click();
  await expect(addCompany.getByText('Enter the company name.')).toBeVisible();
  await addCompany.getByLabel('Company').fill('E2E Tech');
  await addCompany.getByRole('button', { name: 'Save' }).click();
  await expect(addCompany).toBeHidden();
  await expect(company(page)).toContainText('₹0');
  await expect(company(page)).toContainText('<1 mo');

  // First wage contribution, from the company row.
  await chooseCompanyAction(page, 'Add wage');
  const first = page.getByRole('dialog', { name: 'Add PF month' });
  await expectRequiredLabels(first, [
    'pf-portfolio',
    'pf-company',
    'pf-month',
    'pf-year',
    'pf-date',
    'pf-employee',
    'pf-employer',
  ]);
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(first.getByText('Enter the employee amount.')).toBeVisible();
  await expect(first.getByRole('combobox', { name: 'Company' })).toHaveValue('E2E Tech');
  await first.getByLabel('Employee (₹)').fill('1,800');
  await first.getByLabel('Employer (₹)').fill('550');
  await first.getByLabel('Pension, EPS (₹)').fill('1250');
  await first.getByRole('button', { name: 'Save' }).click();
  await expect(first).toBeHidden();
  await expect(company(page)).toContainText('₹2,350');
  // A new company starts at last month's wages
  await expect(company(page)).toContainText(`${mobile ? 'Last wage month ' : ''}${wageLabel(-1)}`);

  // Add next month: the following month with the same amounts, ready to save
  await chooseCompanyAction(page, 'Add wage');
  const next = page.getByRole('dialog', { name: 'Add PF month' });
  await expect(next.getByRole('combobox', { name: 'Company' })).toHaveValue('E2E Tech');
  await expect(next.getByLabel('Employee (₹)')).toHaveValue('1800');
  await expect(next.getByLabel('Pension, EPS (₹)')).toHaveValue('1250');
  // Switching to Interest does not carry the month's amounts over (the title follows the type)
  const typeGroup = (d: typeof next) => d.getByRole('group', { name: 'Type' });
  await typeGroup(next).getByRole('button', { name: 'Interest' }).click();
  const switched = page.getByRole('dialog', { name: 'Add interest' });
  await expect(switched.getByLabel('Employee interest (₹)')).toHaveValue('');
  await expect(switched.getByLabel('Employer interest (₹)')).toHaveValue('');
  await typeGroup(switched).getByRole('button', { name: 'Monthly' }).click();
  await expect(next.getByLabel('Employee (₹)')).toHaveValue('1800');
  await next.getByRole('button', { name: 'Save' }).click();
  await expect(next).toBeHidden();
  await expect(company(page)).toContainText('₹4,700');
  await expect(company(page)).toContainText(`${mobile ? 'Last wage month ' : ''}${wageLabel(0)}`);
  await expect(company(page)).toContainText(mobile ? 'Pension (EPS) ₹2,500' : '₹2,500');

  // Interest: no wage month or pension; it counts for the financial year of its date
  await chooseCompanyAction(page, 'Add interest');
  const interest = page.getByRole('dialog', { name: 'Add interest' });
  await expect(interest.getByLabel('Pension, EPS (₹)')).toHaveCount(0);
  await expect(interest.getByLabel('Wage month')).toHaveCount(0);
  await pickDate(page, interest.getByLabel('Transaction date'), oldAugust());
  await expect(interest.getByText(`Counts for ${fyOf(oldAugust())}`)).toBeVisible();
  await interest.getByLabel('Employee interest (₹)').fill('1000');
  await interest.getByLabel('Employer interest (₹)').fill('500');
  await interest.getByRole('button', { name: 'Save' }).click();
  await expect(interest).toBeHidden();
  await expect(company(page)).toContainText('₹6,200');
  await expect(statCard(page, 'PF balance')).toContainText('₹6,200');
  await expect(statCard(page, 'Pension (EPS)')).toContainText('₹2,500');
  await expect(page.locator('.holdings-summary .stat-note')).toHaveCount(0);

  // A second interest credit in the same financial year is refused with a clear message
  await chooseCompanyAction(page, 'Add interest');
  const again = page.getByRole('dialog', { name: 'Add interest' });
  await pickDate(
    page,
    again.getByLabel('Transaction date'),
    `${new Date().getFullYear() - 2}-09-01`,
  );
  await again.getByLabel('Employee interest (₹)').fill('1');
  await again.getByLabel('Employer interest (₹)').fill('1');
  await again.getByRole('button', { name: 'Save' }).click();
  await expect(
    again.getByText('Interest for this company and financial year is already entered.'),
  ).toBeVisible();
  await again.getByRole('button', { name: 'Cancel' }).click();
  await expect(again).toBeHidden();

  // Filter by financial year (of the transaction date): only the interest row is that far back
  await page.getByRole('tab', { name: 'Passbook' }).click();
  await expect(page.getByText(`Interest ${fyOf(oldAugust())}`).first()).toBeVisible();
  const filters = reportFilters(page);
  await filters.select('Financial year', fyOf(oldAugust()));
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('1 entry');
  await expect(editButton(page, mobile, wageLabel(-1))).toHaveCount(0);
  // Reopening after a choice must not scroll the page (the selected option is brought into
  // view inside the list only)
  const scrollY = () => page.evaluate(() => Math.round(window.scrollY));
  const before = await scrollY();
  await filters.open('Financial year');
  await expect(filters.options.first()).toBeVisible();
  await animationsDone(page);
  expect(await scrollY()).toBe(before);
  await filters.options.first().click();
  await filters.apply();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Financial year' })).toBeHidden();
  if (!mobile) await expect(page.locator('tfoot:visible')).toContainText('3 entries');
  if (mobile) {
    const card = editButton(page, true, wageLabel(0));
    await expect(card.locator('.pf-entry-period')).toHaveText(wageLabel(0));
    await expect(card.locator('.pf-entry-company')).toHaveText('E2E Tech');
    await expect(card.locator('.pf-entry-breakdown')).toContainText('Employee');
    await expect(card.locator('.pf-entry-breakdown')).toContainText('Employer');
    await expect(card.locator('.pf-entry-breakdown')).toContainText('Pension (EPS)');
    await expect(card.locator('.pf-entry-amount')).toHaveCSS('white-space', 'nowrap');
    const contributionDates = await page
      .locator('button.app-ledger-card')
      .evaluateAll((cards) => cards.map((card) => card.getAttribute('data-contribution-date')));
    expect(contributionDates).toEqual(
      [...contributionDates].sort((a, b) => (b ?? '').localeCompare(a ?? '')),
    );
    const [period, companyName] = await Promise.all([
      card.locator('.pf-entry-period').boundingBox(),
      card.locator('.pf-entry-company').boundingBox(),
    ]);
    expect(period?.y).toBeGreaterThan(companyName?.y ?? 0);
  }
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'pf', testInfo.project.name);

  // Edit a month, then delete it
  await editButton(page, mobile, wageLabel(0)).click();
  const edit = page.getByRole('dialog', { name: 'Edit PF entry' });
  await expect(edit.locator('#pf-portfolio')).toBeDisabled();
  await edit.getByLabel('Employee (₹)').fill('2000');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(company(page)).toContainText('₹6,400');

  await editButton(page, mobile, wageLabel(0)).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await edit
    .getByRole('group', { name: 'Confirm delete' })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(edit).toBeHidden();
  await page.getByRole('tab', { name: 'Companies' }).click();
  await expect(company(page)).toContainText('₹3,850');
  await expect(company(page)).toContainText(`${mobile ? 'Last wage month ' : ''}${wageLabel(-1)}`);

  // Employment dates live on the company. Exited companies keep their history but cannot add
  // another month.
  await chooseCompanyAction(page, 'Edit company');
  const dates = page.getByRole('dialog', { name: 'Edit company' });
  // The company starts today, and a same-day exit is valid.
  const exitDate = localIsoDate();
  // Focusing a date while opening the editor should leave the calendar closed.
  await expect(dates.getByLabel('Start date', { exact: true })).toBeFocused();
  await expect(page.getByRole('dialog', { name: 'Choose Date' })).toBeHidden();
  await pickDate(page, dates.getByLabel('Exit date', { exact: true }), exitDate);
  await dates.getByRole('button', { name: 'Save' }).click();
  await expect(dates).toBeHidden();
  if (mobile)
    await expect(company(page).locator('.company-date')).toHaveText([
      /Started \d{1,2} \w{3} \d{4}/,
      /Exited \d{1,2} \w{3} \d{4}/,
    ]);
  else
    await expect(company(page).getByRole('cell', { name: /^\d{1,2} \w{3,4} \d{4}$/ })).toHaveCount(
      2,
    );
  const menu = await companyMenu(page);
  await expect(menu.getByRole('button')).toHaveText(['Edit company']);
});

test('PF companies show and sort tenure by completed months', async ({ page }, testInfo) => {
  const owner_id = await ensureUser(HOLDINGS_EMAIL);
  const ids = await seedPortfolios(owner_id, ['Me']);
  const base = { owner_id, portfolio_id: ids['Me'] };
  await adminInsert('pf_companies', [
    { ...base, company: 'Sample Long', start_date: '2010-03-15', exit_date: '2020-06-15' },
    { ...base, company: 'Sample Short', start_date: '2021-01-15', exit_date: '2023-04-14' },
  ]);
  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/pf');
  const mobile = isMobile(testInfo);
  const rows = page.locator(
    mobile ? '[data-testid^="pf-company-"]' : 'app-data-table[label="PF by company"] tbody tr',
  );
  await expect(rows.first()).toContainText('Sample Short');
  await expect(rows.first()).toContainText(mobile ? 'Tenure 2 yr 2 mo' : '2 yr 2 mo');
  await expect(rows.last()).toContainText('10 yr 3 mo');
  await reportFilters(page).sort('Tenure', 'Descending');
  await expect(rows.first()).toContainText('Sample Long');
  if (!mobile) {
    await page.getByRole('button', { name: 'Tenure', exact: true }).click();
    await expect(rows.first()).toContainText('Sample Short');
  }
  await expectNoHorizontalScroll(page);
});

test('PF portfolio and company dropdowns keep long labels inside the field width', async ({
  page,
}) => {
  const owner_id = await ensureUser(HOLDINGS_EMAIL);
  const portfolio = 'W'.repeat(40);
  const employer =
    'SampleNetworksInternationalEmployeeBenefitsAdministrationServicesPrivateLimited';
  const ids = await seedPortfolios(owner_id, ['Me', portfolio]);
  const base = { owner_id, portfolio_id: ids['Me'], start_date: '2024-01-01' };
  await adminInsert('pf_companies', [
    { ...base, company: 'E2E Tech' },
    { ...base, company: employer },
  ]);
  await signInWithMagicLink(page, HOLDINGS_EMAIL);
  await page.goto('/pf');
  await chooseCompanyAction(page, 'Add wage');
  const dialog = page.getByRole('dialog', { name: 'Add PF month' });
  for (const [field, label, trigger] of [
    ['Portfolio', portfolio, dialog.locator('#pf-portfolio')],
    ['Company', employer, dialog.getByRole('combobox', { name: 'Company' })],
  ] as const) {
    if (field === 'Company') await trigger.fill('Sample');
    else await trigger.click();
    const option = page.getByRole('option', { name: label, exact: true });
    await expect(option).toBeVisible();
    await animationsDone(page);
    const width = await trigger.evaluate((el) => el.closest('.field')!.clientWidth);
    const list = page.getByRole('listbox');
    await expect(list).toBeInViewport({ ratio: 1 });
    expect((await list.boundingBox())!.width, field).toBeLessThanOrEqual(width + 1);
    expect(
      await option.evaluate((el) => el.scrollWidth - el.clientWidth),
      field,
    ).toBeLessThanOrEqual(1);
    await option.click();
    await expect(option).toBeHidden();
    const closedWidth = await trigger.evaluate(
      (el) => el.closest('p-select, p-autocomplete')!.getBoundingClientRect().width,
    );
    expect(closedWidth, field).toBeLessThanOrEqual(width + 1);
    await expectNoHorizontalScroll(page);
  }
});
