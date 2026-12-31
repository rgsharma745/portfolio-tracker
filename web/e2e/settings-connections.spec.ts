import type { Page } from '@playwright/test';
import {
  SETTINGS_EMAIL,
  adminDelete,
  adminSelect,
  chooseOption,
  closeToasts,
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
const row = (page: Page, name: string) =>
  section(page).getByRole('listitem').filter({ hasText: name });

async function open(page: Page): Promise<string> {
  const owner = await ensureUser(SETTINGS_EMAIL);
  for (const table of ['kite_accounts', 'cams_investors']) {
    await adminDelete(table, { owner_id: `eq.${owner}` });
  }
  await seedPortfolios(owner, ['Me', 'Wife']);
  await signInWithMagicLink(page, SETTINGS_EMAIL);
  await openSettings(page);
  return owner;
}

test('Zerodha accounts: add, edit without the secret, delete', async ({ page }, testInfo) => {
  // The Worker still offers an account from its older settings: its id is kept.
  await page.route('**/api/kite/accounts', (route) =>
    route.fulfill({ json: { accounts: [{ id: 'old1', label: 'Older' }] } }),
  );
  const owner = await open(page);
  await expect(section(page).getByText('Sync still uses the older settings')).toBeVisible();
  await expect(section(page).getByText('No CAMS investor yet.')).toBeVisible();

  await section(page).getByRole('button', { name: 'Add Zerodha account' }).click();
  const add = page.getByRole('dialog', { name: 'Add Zerodha account' });
  await expect(add.getByLabel('ID', { exact: true })).toHaveValue('old1');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Enter a name.')).toBeVisible();
  await add.getByLabel('Name').fill('Sample One');
  await add.getByLabel('API key').fill('samplekey1');
  await add.getByLabel('API secret').fill('sampleSecret1');
  await expect(add.getByLabel('API secret')).toHaveAttribute('type', 'password');
  await expectNoHorizontalScroll(page);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(row(page, 'Sample One')).toContainText('ID old1');
  await expect(section(page).getByText('Sync still uses the older settings')).toBeHidden();
  await closeToasts(page);

  // The secret never comes back; the name changes without typing it again.
  await section(page).getByRole('button', { name: 'Edit Sample One' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit Zerodha account' });
  await expect(edit.getByLabel('API secret')).toHaveValue('');
  await expect(edit.getByLabel('API secret')).toHaveAttribute('placeholder', 'Saved');
  await expect(edit.getByLabel('ID', { exact: true })).not.toBeEditable();
  await edit.getByLabel('Name').fill('Sample Renamed');
  await edit.getByLabel('API key').fill('samplekey2');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit.getByText('Enter the API secret for this API key.')).toBeVisible();
  await edit.getByLabel('API key').fill('samplekey1');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  await expect(row(page, 'Sample Renamed')).toBeVisible();
  await closeToasts(page);

  // The same id twice is explained.
  await section(page).getByRole('button', { name: 'Add Zerodha account' }).click();
  await add.getByLabel('Name').fill('Sample Two');
  await add.getByLabel('ID', { exact: true }).fill('old1');
  await add.getByLabel('API key').fill('samplekey3');
  await add.getByLabel('API secret').fill('sampleSecret3');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('This ID is already used.')).toBeVisible();
  await add.getByLabel('ID', { exact: true }).fill('a2');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(row(page, 'Sample Two')).toBeVisible();
  await closeToasts(page);
  await screenshot(page, 'settings-connections', testInfo.project.name);

  await section(page).getByRole('button', { name: 'Edit Sample Renamed' }).click();
  await edit.getByRole('button', { name: 'Delete' }).click();
  await expect(edit.getByText('Delete this account and its API secret?')).toBeVisible();
  await edit.getByRole('button', { name: 'Delete' }).last().click();
  await expect(edit).toBeHidden();
  await expect(row(page, 'Sample Renamed')).toBeHidden();
  const left = await adminSelect('kite_accounts', { owner_id: `eq.${owner}` });
  expect(left.map((account) => account['account'])).toEqual(['a2']);
});

test('CAMS investors: add and edit, keeping the saved passwords', async ({ page }, testInfo) => {
  const owner = await open(page);
  await section(page).getByRole('button', { name: 'Add CAMS investor' }).click();
  const add = page.getByRole('dialog', { name: 'Add CAMS investor' });
  await expect(add.getByLabel('ID', { exact: true })).toHaveValue('a1');
  await add.getByLabel('Name').fill('Sample Investor');
  await add.getByLabel('Email registered with CAMS').fill('sample@example.com');
  await add.getByLabel('PDF password').fill('samplePdf1');
  await add.getByLabel('Gmail app password').fill('abcd efgh ijkl mnop');
  await chooseOption(add.getByRole('combobox', { name: 'Server import portfolio' }), 'Wife');
  await add.getByLabel('CAMS success message').fill('Sent');
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add.getByText('Include {email} and {reference}.')).toBeVisible();
  await add.getByLabel('CAMS success message').fill('Sent to {email}, reference {reference}');
  await expectNoHorizontalScroll(page);
  await screenshot(page, 'settings-cams-investor', testInfo.project.name);
  await add.getByRole('button', { name: 'Save' }).click();
  await expect(add).toBeHidden();
  await expect(row(page, 'Sample Investor')).toContainText('sample@example.com');
  await closeToasts(page);
  const [before] = await adminSelect('cams_investors', { owner_id: `eq.${owner}` });
  expect(before['pan_secret_id']).toBeNull();

  await section(page).getByRole('button', { name: 'Edit Sample Investor' }).click();
  const edit = page.getByRole('dialog', { name: 'Edit CAMS investor' });
  await expect(edit.getByLabel('PDF password')).toHaveValue('');
  await expect(edit.getByLabel('Gmail app password')).toHaveAttribute('placeholder', 'Saved');
  await expect(edit.getByRole('combobox', { name: 'Server import portfolio' })).toContainText(
    'Wife',
  );
  await edit.getByLabel('PAN (optional)').fill('abcde1234f');
  await edit.getByRole('button', { name: 'Save' }).click();
  await expect(edit).toBeHidden();
  const [after] = await adminSelect('cams_investors', { owner_id: `eq.${owner}` });
  expect(after['pan_secret_id']).not.toBeNull();
  expect(after['pdf_password_secret_id']).toBe(before['pdf_password_secret_id']);
  await closeToasts(page);
  await section(page).getByRole('button', { name: 'Edit Sample Investor' }).click();
  await expect(edit.getByLabel('PAN (optional)')).toHaveAttribute('placeholder', 'Saved');
  await expect(edit.getByText('To remove it, delete this investor')).toBeVisible();
});

test('a failed load is shown and nothing can be added', async ({ page }) => {
  await page.route('**/rest/v1/kite_accounts*', (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  // The Worker's list may hold saved accounts, so it must not be taken for the older settings.
  await page.route('**/api/kite/accounts', (route) =>
    route.fulfill({ json: { accounts: [{ id: 'a1', label: 'Sample' }] } }),
  );
  await open(page);
  await expect(section(page).getByText('Could not load your connections.')).toBeVisible();
  await expect(section(page).getByRole('button', { name: 'Add CAMS investor' })).toBeDisabled();
  await expect(section(page).getByText('Sync still uses the older settings')).toBeHidden();
});
