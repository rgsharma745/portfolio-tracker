import type { Page } from '@playwright/test';
import {
  SETTINGS_EMAIL,
  adminSelect,
  closeToasts,
  connectPortfolios,
  ensureUser,
  expect,
  expectNoHorizontalScroll,
  openSettings,
  screenshot,
  seedPortfolios,
  signInWithMagicLink,
  test,
} from './support/fixtures';

// The user of settings.spec.ts: a worker runs one test at a time, so they never overlap.
test.use({ storageState: { cookies: [], origins: [] } });

const section = (page: Page) => page.locator('app-connections-section');
/** A portfolio's Zerodha, CAMS or INDmoney row. */
const row = (page: Page, portfolio: string, kind: string) =>
  section(page)
    .getByRole('list', { name: portfolio, exact: true })
    .getByRole('listitem')
    .filter({ hasText: kind });

async function open(page: Page, inactive: string[] = []) {
  const owner = await ensureUser(SETTINGS_EMAIL);
  const ids = await seedPortfolios(owner, ['Me', 'Wife', 'Closed', 'Old'], inactive);
  if (inactive.length) await connectPortfolios(owner, [ids['Me'], ids['Old']]);
  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);
  return { owner, ids };
}

test('Zerodha: connect a portfolio, edit without the secret, delete', async ({
  page,
}, testInfo) => {
  const { owner, ids } = await open(page);
  await expect(row(page, 'Me', 'Zerodha')).toContainText('Not connected');

  await section(page).getByRole('button', { name: 'Connect Zerodha for Me' }).click();
  const add = page.getByRole('dialog', { name: 'Connect Zerodha for Me' });
  await add.getByLabel('API key').fill('samplekey1');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Enter the API secret for this API key.')).toBeVisible();
  await add.getByLabel('API secret').fill('sampleSecret1');
  await expect(add.getByLabel('API secret')).toHaveAttribute('type', 'password');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'settings-connections-zerodha', testInfo.project.name);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(row(page, 'Me', 'Zerodha')).toContainText('Connected');
  await expect(row(page, 'Wife', 'Zerodha')).toContainText('Not connected');
  await closeToasts(page);

  // The secret never comes back; a new API key needs its own.
  await section(page).getByRole('button', { name: 'Edit Zerodha for Me' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Zerodha for Me' });
  await expect(edit.getByLabel('API key')).toHaveValue('samplekey1');
  await expect(edit.getByLabel('API secret')).toHaveValue('');
  await expect(edit.getByLabel('API secret')).toHaveAttribute('placeholder', 'Saved');
  await edit.getByLabel('API key').fill('samplekey2');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('Enter the API secret for this API key.')).toBeVisible();
  await edit.getByLabel('API secret').fill('sampleSecret2');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await closeToasts(page);

  await section(page).getByRole('button', { name: 'Connect Zerodha for Wife' }).click();
  const second = page.getByRole('dialog', { name: 'Connect Zerodha for Wife' });
  await expect(second.getByLabel('API key')).toHaveValue('');
  await second.getByLabel('API key').fill('samplekey3');
  await second.getByLabel('API secret').fill('sampleSecret3');
  await second.getByRole('button', { name: 'Save' }).click();
  await expect(second).toBeHidden();
  await expect(section(page).getByRole('button', { name: 'Edit Zerodha for Wife' })).toBeVisible();
  await closeToasts(page);

  await section(page).getByRole('button', { name: 'Edit Zerodha for Me' }).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await expect(edit.getByText('Delete this connection and its API secret?')).toBeVisible();
  await edit.getByRole('button', { name: 'Delete' }).last().click();
  await expect(edit).toBeHidden();
  await expect(row(page, 'Me', 'Zerodha')).toContainText('Not connected');
  const left = await adminSelect('kite_accounts', { owner_id: `eq.${owner}` });
  expect(left.map((account) => account['portfolio_id'])).toEqual([ids['Wife']]);
});

test('CAMS: connect a portfolio and edit it, keeping the saved passwords', async ({
  page,
}, testInfo) => {
  const { owner, ids } = await open(page);
  await section(page).getByRole('button', { name: 'Connect CAMS for Wife' }).click();
  const add = page.getByRole('dialog', { name: 'Connect CAMS for Wife' });
  await add.getByLabel('Email registered with CAMS').fill('sample@example.com');
  await add.getByLabel('PDF password').fill('samplePdf1');
  await add.getByLabel('Gmail app password').fill('abcd efgh ijkl mnop');
  await add.getByLabel('CAMS success message').fill('Sent');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Include {email} and {reference}.')).toBeVisible();
  await add.getByLabel('CAMS success message').fill('Sent to {email}, reference {reference}');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'settings-connections-cams', testInfo.project.name);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(row(page, 'Wife', 'CAMS')).toContainText('sample@example.com');
  await expect(row(page, 'Me', 'CAMS')).toContainText('Not connected');
  await closeToasts(page);
  const [before] = await adminSelect('cams_investors', { owner_id: `eq.${owner}` });
  expect(before).toMatchObject({ portfolio_id: ids['Wife'], pan_secret_id: null });

  await section(page).getByRole('button', { name: 'Edit CAMS for Wife' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit CAMS for Wife' });
  await expect(edit.getByLabel('PDF password')).toHaveValue('');
  await expect(edit.getByLabel('Gmail app password')).toHaveAttribute('placeholder', 'Saved');
  await edit.getByLabel('PAN (optional)').fill('abcde1234f');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  const [after] = await adminSelect('cams_investors', { owner_id: `eq.${owner}` });
  expect(after['pan_secret_id']).not.toBeNull();
  expect(after['pdf_password_secret_id']).toBe(before['pdf_password_secret_id']);
  await closeToasts(page);

  // Portfolios that share an email are told apart by PAN; the database's message is shown.
  await section(page).getByRole('button', { name: 'Connect CAMS for Me' }).click();
  const shared = page.getByRole('dialog', { name: 'Connect CAMS for Me' });
  await shared.getByLabel('Email registered with CAMS').fill('sample@example.com');
  await shared.getByLabel('PDF password').fill('samplePdf2');
  await shared.getByLabel('Gmail app password').fill('abcd efgh ijkl mnop');
  await shared.getByRole('button', { name: 'Save' }).click();
  await expect(
    shared.getByText('Portfolios that share a CAMS email each need a PAN.'),
  ).toBeVisible();
  await shared.getByLabel('PAN (optional)').fill('fghij5678k');
  await shared.getByRole('button', { name: 'Save' }).click();
  await expect(shared).toBeHidden();
  await closeToasts(page);

  await section(page).getByRole('button', { name: 'Edit CAMS for Wife' }).click();
  await expect(edit.getByLabel('PAN (optional)')).toHaveAttribute('placeholder', 'Saved');
  await expect(edit.getByText('To remove it, delete this connection')).toBeVisible();
});

test('INDmoney: save, change and delete a Client ID', async ({ page }, testInfo) => {
  const { owner, ids } = await open(page);
  await section(page).getByRole('button', { name: 'Connect INDmoney for Me' }).click();
  const add = page.getByRole('dialog', { name: 'Connect INDmoney for Me' });
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Enter the Client ID, without spaces.')).toBeVisible();
  await add.getByLabel('Client ID').fill('sample-client-1');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'settings-connections-indmoney', testInfo.project.name);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(row(page, 'Me', 'INDmoney')).toContainText('Client ID saved');
  await expect(row(page, 'Wife', 'INDmoney')).toContainText('Not connected');
  await closeToasts(page);

  await section(page).getByRole('button', { name: 'Edit INDmoney for Me' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit INDmoney for Me' });
  await expect(edit.getByLabel('Client ID')).toHaveValue('sample-client-1');
  await edit.getByLabel('Client ID').fill('sample-client-2');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  const saved = () => adminSelect('indmoney_accounts', { owner_id: `eq.${owner}` });
  const rows = await saved();
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ portfolio_id: ids['Me'], client_id: 'sample-client-2' });
  await closeToasts(page);

  await section(page).getByRole('button', { name: 'Edit INDmoney for Me' }).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await expect(edit.getByText('Delete this Client ID?')).toBeVisible();
  await edit.getByRole('button', { name: 'Delete' }).last().click();
  await expect(edit).toBeHidden();
  await expect(row(page, 'Me', 'INDmoney')).toContainText('Not connected');
  expect(await saved()).toEqual([]);
});

test('an inactive portfolio shows only while it has a saved connection', async ({
  page,
}, testInfo) => {
  await open(page, ['Closed', 'Old']);
  await expect(section(page).getByRole('heading', { name: 'Old' })).toContainText('Inactive');
  await expect(section(page).getByRole('heading', { name: 'Closed' })).toHaveCount(0);
  await expect(section(page).getByRole('button', { name: 'Edit CAMS for Me' })).toHaveText('Edit');
  await expect(section(page).getByRole('button', { name: 'Connect CAMS for Wife' })).toHaveText(
    'Connect',
  );
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'settings-connections-light', testInfo.project.name);
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await screenshot(page, 'settings-connections-dark', testInfo.project.name);
  await section(page).getByRole('button', { name: 'Edit Zerodha for Old' }).click();
  await expect(page.getByRole('dialog', { name: 'Edit Zerodha for Old' })).toBeVisible();
});

test('a failed load is shown and nothing can be added', async ({ page }) => {
  await page.route('**/rest/v1/kite_accounts*', (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await open(page);
  await expect(section(page).getByText('Could not load your connections.')).toBeVisible();
  await expect(section(page).getByRole('button')).toHaveCount(0);
});
