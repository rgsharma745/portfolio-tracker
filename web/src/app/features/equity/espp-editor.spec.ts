import { MessageService } from '@openng/optimus-ui/api';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { EquityService, type EsppOffering, type EsppWallet } from '../../core/data/equity.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { EsppEditor } from './espp-editor';
import { esppDraft } from './espp-form';

const wallet: EsppWallet = {
  id: 'w1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  security_id: 'sec1',
  currency: 'USD',
  mode: 'offering',
  tracked_from: '2026-01-01',
};

const offering: EsppOffering = {
  id: 'off1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  wallet_id: 'w1',
  label: 'H1 2026',
  starts_on: '2026-01-01',
  ends_on: '2026-12-31',
  first_purchase_on: '2026-06-30',
  second_purchase_on: '2026-12-31',
  reference: null,
};

interface EsppEditorTestApi {
  fields(): { key: string }[];
  setField(key: string, value: string): void;
  suggestSixMonthDates(): void;
  save(): Promise<void>;
  remove(): Promise<void>;
  draft(): { values: Record<string, string> };
  visible(): boolean;
  error(): string | null;
}

describe('EsppEditor', () => {
  function setup(saveResult: string | null = null, reject = false) {
    const save = reject
      ? vi.fn(() => Promise.reject(new Error('network')))
      : vi.fn(() => Promise.resolve(saveResult));
    const remove = vi.fn(() => Promise.resolve(saveResult));
    const ledger = signal({
      securities: [
        {
          id: 'sec1',
          owner_id: 'o1',
          name: 'Sample Corp',
          market: 'US',
          symbol: 'SMPL',
          currency: 'USD',
          private_price: null,
          private_price_date: null,
        },
      ],
      grants: [],
      schedule: [],
      events: [],
      lots: [],
      sales: [],
      saleDetails: [],
      wallets: [wallet],
      offerings: [offering],
      entries: [],
      purchases: [],
      activity: [],
    });

    TestBed.configureTestingModule({
      imports: [EsppEditor],
      providers: [
        MessageService,
        { provide: EquityService, useValue: { ledger, save, remove } },
        {
          provide: PortfolioService,
          useValue: {
            active: signal([{ id: 'p1', name: 'Me', is_active: true }]),
            scopeIds: signal(['p1']),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(EsppEditor);
    return {
      fixture,
      cmp: fixture.componentInstance as unknown as EsppEditorTestApi,
      save,
      remove,
    };
  }

  it('computes fields for wallets, offerings, wallet entries, and purchases', () => {
    const { fixture, cmp } = setup();
    fixture.componentRef.setInput('wallets', [wallet]);

    fixture.componentRef.setInput('draft', esppDraft('espp_wallets', { portfolio_id: 'p1' }));
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('tracked_from');

    fixture.componentRef.setInput('draft', esppDraft('espp_offerings', { wallet_id: 'w1' }));
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('first_purchase_on');

    fixture.componentRef.setInput(
      'draft',
      esppDraft('espp_wallet_entries', { wallet_id: 'w1', kind: 'transfer', offering_id: 'off1' }),
    );
    fixture.detectChanges();
    expect(cmp['fields']().map((f: { key: string }) => f.key)).toContain('to_offering_id');

    fixture.componentRef.setInput(
      'draft',
      esppDraft('espp_purchases', {
        wallet_id: 'w1',
        offering_id: 'off1',
        purchased_on: '2026-06-30',
        currency: 'USD',
      }),
    );
    fixture.detectChanges();
    const keys = cmp['fields']().map((f: { key: string }) => f.key);
    expect(keys).toContain('scheduled_on');
    expect(keys).toContain('funded_on');
    expect(keys).toContain('payroll_fx');
  });

  it('updates dependent fields, suggests 6-month dates, and saves/removes', async () => {
    const { fixture, cmp, save, remove } = setup();
    fixture.componentRef.setInput('wallets', [wallet]);
    fixture.componentRef.setInput(
      'draft',
      esppDraft('espp_purchases', {
        wallet_id: '',
        offering_id: 'off1',
        purchased_on: '2026-06-30',
        currency: 'INR',
      }),
    );
    fixture.detectChanges();

    cmp['setField']('wallet_id', 'w1');
    expect(cmp['draft']().values['currency']).toBe('USD');
    cmp['setField']('purchased_on', '2026-07-01');
    expect(cmp['draft']().values['funded_on']).toBe('2026-07-01');
    cmp['setField']('refund_on', '2026-07-02');

    // Validation failure blocks save
    await cmp['save']();
    expect(save).not.toHaveBeenCalled();

    // Valid offering with suggested dates saves and closes
    fixture.componentRef.setInput(
      'draft',
      esppDraft('espp_offerings', {
        wallet_id: 'w1',
        label: '2026 Plan',
        starts_on: '2026-01-01',
      }),
    );
    fixture.detectChanges();
    cmp['suggestSixMonthDates']();
    expect(cmp['draft']().values['ends_on']).toBe('2027-01-01');
    expect(cmp['draft']().values['first_purchase_on']).toBe('2026-07-01');

    await cmp['save']();
    expect(save).toHaveBeenCalledTimes(1);
    expect(cmp['visible']()).toBe(false);

    await cmp['remove']();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('surfaces save errors and thrown exceptions', async () => {
    const { fixture, cmp } = setup('Server error');
    fixture.componentRef.setInput('wallets', [wallet]);
    fixture.componentRef.setInput(
      'draft',
      esppDraft('espp_offerings', {
        wallet_id: 'w1',
        label: '2026 Plan',
        starts_on: '2026-01-01',
        ends_on: '2026-12-31',
      }),
    );
    fixture.detectChanges();
    await cmp['save']();
    expect(cmp['error']()).toBe('Server error');

    TestBed.resetTestingModule();
    const thrown = setup(null, true);
    thrown.fixture.componentRef.setInput('wallets', [wallet]);
    thrown.fixture.componentRef.setInput(
      'draft',
      esppDraft('espp_offerings', {
        wallet_id: 'w1',
        label: '2026 Plan',
        starts_on: '2026-01-01',
        ends_on: '2026-12-31',
      }),
    );
    thrown.fixture.detectChanges();
    await thrown.cmp['save']();
    expect(thrown.cmp['error']()).toBe(
      'Could not save the ESPP entry. Check the connection and try again.',
    );
  });
});
