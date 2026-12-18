import type { EsppOffering, EsppWallet } from '../../core/data/equity.service';
import { editEspp, esppDraft, esppRecord, validateEspp } from './espp-form';

const wallet: EsppWallet = {
  id: 'w1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  security_id: 'sec1',
  currency: 'INR',
  mode: 'exact',
  tracked_from: '2026-01-01',
};

const offering: EsppOffering = {
  id: 'off1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  wallet_id: 'w1',
  label: 'H1 2026',
  starts_on: '2026-01-01',
  ends_on: '2026-06-30',
  first_purchase_on: '2026-03-31',
  second_purchase_on: '2026-06-30',
  reference: null,
};

describe('espp-form', () => {
  it('validates sell to cover and clears tax shares when switching to salary', () => {
    const draft = esppDraft('espp_purchases', {
      quantity: '2',
      tax_units: '2.5',
      tax_paid_inr: '125.50',
    });
    expect(draft.values['tax_method']).toBe('cover');
    expect(validateEspp(draft, [], wallet, offering, '2026-11-01')['tax_units']).toBeDefined();
    draft.values['tax_method'] = 'salary';
    expect(esppRecord(draft, wallet)).toMatchObject({
      row: { tax_units: null, tax_paid_inr: 125.5 },
    });
  });

  it('converts entities to edit drafts', () => {
    const draft = editEspp('espp_offerings', offering);
    expect(draft.editing).toBe(true);
    expect(draft.values['label']).toBe('H1 2026');
    expect(draft.values['reference']).toBe('');
  });

  it('validates offerings, wallet entries, and purchases', () => {
    const badOffering = esppDraft('espp_offerings', {
      label: '',
      starts_on: '2026-06-01',
      ends_on: '2026-05-01',
      first_purchase_on: '2026-04-01',
      second_purchase_on: '2026-03-01',
    });
    const offErrs = validateEspp(
      badOffering,
      [{ key: 'label', label: 'Label', required: true }],
      wallet,
      undefined,
      '2026-11-01',
    );
    expect(offErrs['label']).toBeDefined();
    expect(offErrs['ends_on']).toBeDefined();
    expect(offErrs['first_purchase_on']).toBeDefined();
    expect(offErrs['second_purchase_on']).toBeDefined();

    const badEntry = esppDraft('espp_wallet_entries', {
      kind: 'transfer',
      offering_id: 'off1',
      to_offering_id: 'off1',
      posted_on: '2025-12-31',
      amount: '0',
    });
    const entryErrs = validateEspp(
      badEntry,
      [
        { key: 'posted_on', label: 'Date', type: 'date' },
        { key: 'amount', label: 'Amount', type: 'decimal', signed: true },
      ],
      wallet,
      offering,
      '2026-11-01',
    );
    expect(entryErrs['posted_on']).toBeDefined();
    expect(entryErrs['amount']).toBeDefined();
    expect(entryErrs['to_offering_id']).toBeDefined();

    const openingErrs = validateEspp(
      esppDraft('espp_wallet_entries', { kind: 'opening', posted_on: '2026-02-01' }),
      [],
      wallet,
      offering,
      '2026-11-01',
    );
    expect(openingErrs['posted_on']).toBeDefined();

    const badPurchase = esppDraft('espp_purchases', {
      purchased_on: '2026-07-01',
      delivered_on: '2026-06-01',
      funded_on: '2025-12-01',
      refund_on: '2026-02-01',
      refund_amount: '',
      currency: 'USD',
      payroll_fx_on: '2026-07-01',
      payroll_fx: '',
    });
    const purErrs = validateEspp(badPurchase, [], wallet, offering, '2026-11-01');
    expect(purErrs['purchased_on']).toBeDefined();
    expect(purErrs['delivered_on']).toBeDefined();
    expect(purErrs['funded_on']).toBeDefined();
    expect(purErrs['refund_amount']).toBeDefined();
    expect(purErrs['payroll_fx']).toBeDefined();
  });

  it('builds records for wallets, offerings, entries, and purchases', () => {
    expect(
      esppRecord(
        esppDraft('espp_wallets', {
          portfolio_id: 'p1',
          security_id: 'sec1',
          currency: 'INR',
          mode: 'exact',
          tracked_from: '2026-01-01',
        }),
      ),
    ).toMatchObject({ table: 'espp_wallets' });

    expect(
      esppRecord(
        esppDraft('espp_offerings', {
          label: ' H1 2026 ',
          starts_on: '2026-01-01',
          ends_on: '2026-06-30',
        }),
        wallet,
      ),
    ).toMatchObject({ table: 'espp_offerings', row: { label: 'H1 2026' } });

    expect(
      esppRecord(
        esppDraft('espp_wallet_entries', {
          kind: 'deduction',
          posted_on: '2026-02-01',
          amount: '1000',
          to_offering_id: 'off2',
        }),
        wallet,
      ),
    ).toMatchObject({ table: 'espp_wallet_entries', row: { to_offering_id: null, amount: 1000 } });

    expect(
      esppRecord(
        esppDraft('espp_purchases', {
          offering_id: 'off1',
          purchased_on: '2026-03-31',
          quantity: '10',
          price: '15',
          fees: '0',
          currency: 'USD',
          wallet_amount: '12000',
          actual_cost_inr: '12000',
          payroll_fx: '85',
          payroll_fx_on: '2026-03-31',
        }),
        wallet,
      ),
    ).toMatchObject({
      table: 'espp_purchases',
      row: { actual_cost_inr: null, wallet_amount: 12000, payroll_fx: 85 },
    });
  });
});
