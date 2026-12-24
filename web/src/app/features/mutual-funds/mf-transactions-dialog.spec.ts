import { ApplicationRef, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { HoldingsService } from '../../core/data/holdings.service';
import { MfTransaction, MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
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

async function render(
  rows: MfTransaction[],
  row: MfRow,
  mobile = false,
  category: string | null = null,
) {
  const portfolios = signal<{ id: string; tax_slab: number | null }[]>([]);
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
      {
        provide: HoldingsService,
        useValue: { navs: signal([{ scheme_code: row.code, category }]) },
      },
      { provide: PortfolioService, useValue: { portfolios } },
      { provide: BreakpointService, useValue: { isMobile: signal(mobile) } },
    ],
  });
  const fixture = TestBed.createComponent(MfTransactionsDialog);
  fixture.componentRef.setInput('row', row);
  await fixture.whenStable();
  return { fixture, transactions, error, portfolios };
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

describe('MfTransactionsDialog long and short term', () => {
  const held = (units: number, invested: number): MfRow => {
    const row = fund('a', units);
    return { ...row, code: 'a', nav: 50, holding: { ...row.holding, units, invested } };
  };
  const bought = (
    id: number,
    transaction_date: string,
    units: number,
    amount: number,
    balance: number,
  ) => ({
    ...history('a', 1)[0],
    id: `t${id}`,
    transaction_date,
    units,
    amount,
    balance,
  });
  const terms = () =>
    Array.from(document.querySelectorAll('.terms :is(span, p)'), (el) =>
      el.textContent.trim(),
    ).join(' ') || null;
  const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10);
  const rows = [bought(1, daysAgo(500), 60, 1200, 60), bought(2, daysAgo(30), 40, 2400, 100)];
  const equity = 'Equity Scheme - Large Cap Fund';

  it('shows units and signed P&L for each term', async () => {
    const { error } = await render(rows, held(100, 3600), false, equity);
    expect(terms()).toBe(
      'Long Term Units 60 Long Term Profit/Loss +₹1,800 Est. LTCG Tax ₹225 ' +
        'Short Term Units 40 Short Term Profit/Loss -₹400 Est. STCG Tax ₹0 ' +
        'Estimated tax if sold today, before cess and surcharge. ' +
        'The ₹1.25 lakh yearly exemption for equity funds is not deducted.',
    );
    error.set('failed');
    await TestBed.inject(ApplicationRef).whenStable();
    expect(terms()).toBeNull();
  });

  it('explains units it cannot split and a different cost', async () => {
    const { fixture } = await render(rows, held(100, 3600));
    expect(terms()).toContain('60 units are not split: they were held over 12 months');
    fixture.componentRef.setInput('row', held(130, 3600));
    await fixture.whenStable();
    expect(terms()).toContain('30 units are not split: their purchase date');
    fixture.componentRef.setInput('row', held(90, 3600));
    await fixture.whenStable();
    expect(terms()).toContain('Long Term Units — Long Term Profit/Loss —');
    expect(terms()).toContain('does not match the units you hold');
  });

  it('notes a cost that differs from the holding', async () => {
    await render(rows, held(100, 5000), false, equity);
    expect(terms()).toContain('do not add up to Absolute P&L');
  });

  it('adds stamp duty to each purchase, so the cost matches the holding', async () => {
    const net = rows.map((row) => ({ ...row, amount: row.amount - 2 }));
    const { transactions } = await render(net, held(100, 3600), false, equity);
    expect(terms()).toContain('do not add up to Absolute P&L');
    transactions.set(net.map((row) => ({ ...row, stamp_duty: 2 })));
    await TestBed.inject(ApplicationRef).whenStable();
    expect(terms()).not.toContain('do not add up');
    expect(terms()).toContain('Long Term Profit/Loss +₹1,800');
    expect(document.querySelector('.p-dialog')?.textContent).toContain('₹1,200');
  });

  it('names the slab rate, and says when short-term tax cannot be estimated', async () => {
    const gain = [bought(1, daysAgo(30), 40, 1000, 40)];
    const { fixture, portfolios } = await render(
      gain,
      held(40, 1000),
      false,
      'Debt Scheme - Liquid Fund',
    );
    expect(terms()).toContain('Est. STCG Tax Slab rate');
    expect(terms()).toContain('Set this portfolio’s slab in Settings');
    expect(terms()).not.toContain('exemption');
    portfolios.set([
      { id: 'other', tax_slab: 5 },
      { id: 'me', tax_slab: 30 },
    ]);
    await fixture.whenStable();
    expect(terms()).toContain('Est. STCG Tax ₹300');
    expect(terms()).toContain('this portfolio’s 30% income tax slab');
    TestBed.resetTestingModule();
    await render(gain, held(40, 1000));
    expect(terms()).toContain('Est. STCG Tax —');
    expect(terms()).toContain('Short-term tax is not estimated');
  });

  it('notes old equity units, and has no tax note without a gain', async () => {
    const old = [bought(1, '2017-06-01', 40, 1000, 40)];
    const { fixture } = await render(old, held(40, 1000), false, equity);
    expect(terms()).toContain('units bought before February 2018');
    fixture.componentRef.setInput('row', { ...held(40, 1000), nav: 10 });
    await fixture.whenStable();
    expect(terms()).toContain('Est. LTCG Tax ₹0');
    expect(terms()).not.toContain('Estimated tax');
  });

  it('has nothing to show for a sold fund or one without transactions', async () => {
    const { fixture, transactions } = await render(rows, held(0, 0), false, equity);
    expect(terms()).toBeNull();
    transactions.set([]);
    fixture.componentRef.setInput('row', held(100, 3600));
    await fixture.whenStable();
    expect(terms()).toBeNull();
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
