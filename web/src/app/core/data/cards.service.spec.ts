import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { CardsService, type CreditCard } from './cards.service';
import { RefreshService } from './refresh.service';
import { SUPABASE } from './supabase.client';

function fakeSupabase(
  options: {
    cards?: unknown[];
    bills?: unknown[];
    error?: { code: string } | null;
  } = {},
) {
  const ops: { table: string; op: string; args: unknown[] }[] = [];
  const builder = (table: string) => {
    const data = table === 'credit_cards' ? (options.cards ?? []) : (options.bills ?? []);
    const result = { data: options.error ? null : data, error: options.error ?? null };
    const b: Record<string, unknown> = {
      then: (resolve: (v: unknown) => void) => resolve(result),
    };
    for (const op of ['select', 'order', 'eq', 'insert', 'update', 'delete', 'upsert']) {
      b[op] = (...args: unknown[]) => {
        ops.push({ table, op, args });
        return b;
      };
    }
    return b;
  };
  return { client: { from: (table: string) => builder(table) }, ops };
}

function setup(options: Parameters<typeof fakeSupabase>[0] = {}, signedIn = false) {
  const fake = fakeSupabase(options);
  const isSignedIn = signal(signedIn);
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: fake.client },
      { provide: AuthService, useValue: { isSignedIn } },
    ],
  });
  return {
    service: TestBed.inject(CardsService),
    refresher: TestBed.inject(RefreshService),
    isSignedIn,
    ops: fake.ops,
  };
}

const card: CreditCard = {
  id: 'c1',
  owner_id: 'o1',
  portfolio_id: 'p1',
  name: 'Sample Card',
  bank: null,
  bill_day: 15,
  due_day: 5,
  is_active: true,
  created_at: '',
  updated_at: '',
};

describe('CardsService', () => {
  it('loads cards and flattens joined card info onto bills', async () => {
    const { service, refresher } = setup({
      cards: [card],
      bills: [
        {
          id: 'b1',
          card_id: 'c1',
          owner_id: 'o1',
          statement_month: '2026-11',
          due_date: '2026-12-05',
          amount: 1200,
          paid_amount: 0,
          paid_on: null,
          notes: null,
          created_at: '',
          updated_at: '',
          credit_cards: { name: 'Sample Card', portfolio_id: 'p1' },
        },
      ],
    });
    await service.load();
    expect(service.loaded()).toBe(true);
    expect(service.cards()).toEqual([card]);
    expect(service.bills()[0]).toMatchObject({ card_name: 'Sample Card', portfolio_id: 'p1' });
    expect(refresher.lastUpdated()).not.toBeNull();
  });

  it('sets error when load fails and resets loaded on sign-out', async () => {
    const { service } = setup({ error: { code: '500' } });
    await service.load();
    expect(service.error()).toBe('Could not load your cards.');
    expect(service.loaded()).toBe(false);

    TestBed.resetTestingModule();
    const signed = setup({}, true);
    TestBed.tick();
    await vi.waitFor(() => expect(signed.service.loaded()).toBe(true));
    signed.isSignedIn.set(false);
    TestBed.tick();
    expect(signed.service.loaded()).toBe(false);
  });

  it('saves/removes cards, creates bills, and updates/marks-paid/removes bills', async () => {
    const { service, ops } = setup({ cards: [card], bills: [] });
    expect(
      await service.saveCard({ portfolio_id: 'p1', name: 'Sample Card', bill_day: 15, due_day: 5 }),
    ).toBeNull();
    expect(
      await service.saveCard(
        { portfolio_id: 'p1', name: 'Sample Card', bill_day: 15, due_day: 5 },
        'c1',
      ),
    ).toBeNull();
    expect(await service.removeCard('c1')).toBeNull();

    const skipped = await service.createBills(
      [{ ...card, id: 'c2', name: 'Incomplete', bill_day: null }],
      '2026-11',
    );
    expect(skipped).toEqual({ error: null, created: 0, skipped: ['Incomplete'] });

    const created = await service.createBills([card], '2026-11');
    expect(created).toEqual({ error: null, created: 1, skipped: [] });

    await service.markPaid(
      {
        id: 'b1',
        card_id: 'c1',
        owner_id: 'o1',
        statement_month: '2026-11',
        due_date: '2026-12-05',
        amount: 1200,
        paid_amount: 0,
        paid_on: null,
        notes: null,
        created_at: '',
        updated_at: '',
        card_name: 'Sample Card',
        portfolio_id: 'p1',
      },
      '2026-12-01',
    );
    expect(await service.removeBill('b1')).toBeNull();
    expect(ops.some((o) => o.table === 'card_bills' && o.op === 'upsert')).toBe(true);
    expect(ops.some((o) => o.table === 'card_bills' && o.op === 'delete')).toBe(true);
  });

  it('maps duplicate card name error on 23505', async () => {
    const { service } = setup({ error: { code: '23505' } });
    expect(
      await service.saveCard({ portfolio_id: 'p1', name: 'Sample Card', bill_day: 15, due_day: 5 }),
    ).toBe('A card with this name already exists.');
  });
});
