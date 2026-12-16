import type { Page } from '@playwright/test';
import { expect } from './fixtures';

/** Exercise the phone sheet and the desktop column popovers with the same choices. */
export function reportFilters(page: Page, mobile: boolean) {
  const sheet = page.getByRole('dialog', { name: /^(Sort & Filter|Filter)$/ });
  const trigger = page.getByRole('button', { name: /^Filter( \d+)?$/ });
  const header = (name: string) =>
    page.getByRole('button', { name: new RegExp('^Filter by ' + name + ',') });
  const options = (name: string) =>
    mobile
      ? sheet.getByRole('radio')
      : page.getByRole('dialog', { name, exact: true }).getByRole('button');
  async function open(name: string) {
    if (!mobile) return header(name).click();
    await trigger.click();
    await sheet.getByRole('button', { name, exact: true }).click();
  }
  async function apply() {
    if (mobile) await sheet.getByRole('button', { name: 'Apply', exact: true }).click();
  }
  async function select(name: string, value: string) {
    await open(name);
    if (mobile) await sheet.getByRole('radio', { name: value, exact: true }).check();
    else await page.getByRole('button', { name: value, exact: true }).click();
    await apply();
  }
  async function selected(name: string, value: string) {
    if (!mobile) return expect(header(name)).toHaveText(value);
    await open(name);
    await expect(sheet.getByRole('radio', { name: value, exact: true })).toBeChecked();
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  }
  async function clear() {
    if (!mobile) return page.getByRole('button', { name: 'Clear filters' }).click();
    await trigger.click();
    await sheet.getByRole('button', { name: 'Clear All' }).click();
    await apply();
  }
  async function sort(name: string, order: 'Ascending' | 'Descending') {
    await page.getByRole('button', { name: /^Sort by / }).click();
    await sheet.getByRole('radio', { name, exact: true }).check();
    const direction = sheet.getByRole('button', { name: /^(Asc|Desc)$/ });
    const short = order === 'Ascending' ? 'Asc' : 'Desc';
    if ((await direction.innerText()).trim() !== short) await direction.click();
    await expect(direction).toHaveAccessibleName(short);
    await apply();
  }
  return { sheet, trigger, open, select, selected, clear, sort, apply, options };
}
