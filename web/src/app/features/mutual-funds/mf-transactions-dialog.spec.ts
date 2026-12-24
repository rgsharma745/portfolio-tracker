import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { MfTransaction, MfTransactionsService } from '../../core/data/mf-transactions.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { MfRow } from './mf-rows';
import { transactionLabel, transactionSide } from './mf-transaction-label';
import { MfTransactionsDialog } from './mf-transactions-dialog';

const fund = (id: string, units = 10) =>
  ({
    id,
    name: `Fund ${id}`,
    folio: 'f1',
    units,
    pl: 100,
    holding: { id, portfolio_id: 'me', folio: 'f1', scheme_code: id, scheme_name: `Fund ${id}` },
  }) as unknown as MfRow;

const history = (code: string, count: number) =>
  Array.from(
    { length: count },
    (_, i) =>
      ({
        id: `${code}-${i}`,
        portfolio_id: 'me',
        folio: 'f1',
        scheme_code: code,
        scheme_name: `Fund ${code}`,
        transaction_date: '2024-01-01',
        transaction_type: 'PURCHASE_SIP',
        transaction_side: 'buy',
        amount: i + 1,
        units: 1,
        nav: 40,
      }) as MfTransaction,
  );

async function render(rows: MfTransaction[], row: MfRow, mobile = false) {
  const transactions = signal(rows);
  const error = signal<string | null>(null);
  TestBed.configureTestingModule({
    imports: [MfTransactionsDialog],
    providers: [
      provideRouter([]),
      {
        provide: MfTransactionsService,
        useValue: { transactions, error, loaded: signal(true), loading: signal(false) },
      },
      { provide: BreakpointService, useValue: { isMobile: signal(mobile) } },
    ],
  });
  const fixture = TestBed.createComponent(MfTransactionsDialog);
  fixture.componentRef.setInput('row', row);
  await fixture.whenStable();
  return { fixture, transactions, error };
}

const report = () => document.querySelector('.p-paginator-current')?.textContent.trim();
async function next(fixture: ComponentFixture<MfTransactionsDialog>): Promise<void> {
  document.querySelector<HTMLButtonElement>('.p-paginator-next')!.click();
  await fixture.whenStable();
}

describe('MfTransactionsDialog', () => {
  it('shows ten transactions a page and starts each fund on its first page', async () => {
    const { fixture } = await render([...history('a', 24), ...history('b', 11)], fund('a'));
    expect(report()).toBe('1–10 of 24');
    expect(document.querySelectorAll('tbody tr')).toHaveLength(10);
    await next(fixture);
    await next(fixture);
    expect(report()).toBe('21–24 of 24');
    expect(document.querySelectorAll('tbody tr')).toHaveLength(4);
    fixture.componentRef.setInput('row', fund('b'));
    await fixture.whenStable();
    expect(report()).toBe('1–10 of 11');
  });

  it('keeps the page across a refresh and falls back when that page is gone', async () => {
    const { fixture, transactions } = await render(history('a', 24), fund('a'));
    await next(fixture);
    await next(fixture);
    transactions.set(history('a', 25));
    await fixture.whenStable();
    expect(report()).toBe('21–25 of 25');
    transactions.set(history('a', 15));
    await fixture.whenStable();
    expect(report()).toBe('11–15 of 15');
  });

  it('has no pager for a single page, and totals a closed fund over every page', async () => {
    const { fixture, transactions } = await render(history('a', 10), fund('a', 0), true);
    expect(report()).toBeUndefined();
    expect(document.querySelectorAll('.p-dialog li')).toHaveLength(10);
    transactions.set(history('a', 20));
    await fixture.whenStable();
    expect(document.querySelector('.p-dialog')?.textContent).toContain('₹210');
  });

  it('shows the load error without a pager', async () => {
    const { fixture, error } = await render(history('a', 24), fund('a'));
    error.set('failed');
    await fixture.whenStable();
    expect(report()).toBeUndefined();
    expect(document.querySelector('.p-dialog')?.textContent).toContain(
      'Could not load transactions',
    );
  });
});

describe('transaction labels', () => {
  it('writes types in sentence case and names the side', () => {
    expect(transactionLabel('PURCHASE_SIP')).toBe('SIP purchase');
    expect(transactionLabel('SWITCH_OUT')).toBe('Switch out');
    expect(transactionLabel('TDS_TAX')).toBe('TDS');
    expect([transactionSide('buy'), transactionSide('sell'), transactionSide(null)]).toEqual([
      'Buy',
      'Sell',
      null,
    ]);
  });
});
