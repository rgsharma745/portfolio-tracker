import type { Page } from '@playwright/test';
import { expect } from './fixtures';

export function reportFilters(page: Page) {
  const sheet = page.getByRole('dialog', { name: /^(Sort & Filter|Filter)$/ });
  const trigger = page.getByRole('button', { name: /^Filter( \d+)?$/ });
  const options = sheet.getByRole('radio');
  async function open(name: string) {
    await trigger.click();
    await sheet.getByRole('button', { name, exact: true }).click();
  }
  async function apply() {
    await sheet.getByRole('button', { name: 'Apply', exact: true }).click();
  }
  async function select(name: string, value: string) {
    await open(name);
    await sheet.getByRole('radio', { name: value, exact: true }).check();
    await apply();
  }
  /** Ticks these choices of a multi-select filter; the ones ticked before stay. */
  async function tick(name: string, ...values: string[]) {
    await open(name);
    for (const value of values)
      await sheet.getByRole('checkbox', { name: value, exact: true }).check();
  }
  async function selected(name: string, value: string) {
    await open(name);
    await expect(sheet.getByRole('radio', { name: value, exact: true })).toBeChecked();
    await sheet.getByRole('button', { name: 'Close', exact: true }).click();
  }
  async function clear() {
    await trigger.click();
    await sheet.getByRole('button', { name: 'Clear All', exact: true }).click();
    await expect(sheet).toBeHidden();
  }
  async function sort(name: string, order: 'Ascending' | 'Descending') {
    await page.getByRole('button', { name: /^Sort by / }).click();
    const radio = sheet.getByRole('radio', { name, exact: true });
    await radio.check();
    const option = radio.locator('xpath=ancestor::div[contains(@class, "sort-option")]');
    const direction = option.getByRole('button', { name: /^(Ascending|Descending)$/ });
    await expect(direction).toBeVisible();
    if ((await direction.innerText()).trim() !== order) await direction.click();
    await expect(direction).toHaveAccessibleName(order);
    await expect(
      direction.locator(order === 'Ascending' ? '.pi-arrow-up' : '.pi-arrow-down'),
    ).toBeVisible();
    await apply();
  }
  return { sheet, trigger, open, select, tick, selected, clear, sort, apply, options };
}
