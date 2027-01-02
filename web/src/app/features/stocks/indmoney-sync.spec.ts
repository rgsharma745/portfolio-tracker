import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IndmoneyHolding } from '../../core/calc/indmoney';
import { ConnectionsService } from '../../core/data/connections.service';
import {
  Answer,
  IndmoneyService,
  IndmoneyWallet,
  TrackerUsAccount,
} from '../../core/data/indmoney.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { SuccessNotifications } from '../../shared/ui/success-notifications';
import { IndmoneySync } from './indmoney-sync';

const HOLDING: IndmoneyHolding = {
  securityId: '100001',
  symbol: 'SMPL',
  quantity: 2.5,
  avgPrice: 20,
  invested: 50,
  updatedAt: '2026-12-20T14:00:00Z',
};
const TRACKER: TrackerUsAccount = {
  positions: [{ id: 'h1', symbol: 'SMPL', quantity: '2', avgPrice: 20, invested: 40 }],
  latestTrades: new Map(),
  cash: 300,
  hasTrades: true,
  hasSync: false,
};
/** A portfolio without trades: its holdings can be imported. */
const IMPORTED: TrackerUsAccount = {
  ...TRACKER,
  positions: [...TRACKER.positions, { ...TRACKER.positions[0], id: 'h2', symbol: 'ZOLD' }],
  cash: null,
  hasTrades: false,
};

async function render(clientId = false) {
  const indmoney = {
    signIn: vi.fn<IndmoneyService['signIn']>(() => Promise.resolve({ value: 'issued-token' })),
    profile: vi.fn<IndmoneyService['profile']>(() =>
      Promise.resolve({
        value: { userId: '202', accounts: [{ status: 'OPEN', ending: '1234' }] },
      }),
    ),
    holdings: vi.fn((): Promise<Answer<IndmoneyHolding[]>> =>
      Promise.resolve({ value: [HOLDING] }),
    ),
    wallets: vi.fn((): Promise<Answer<IndmoneyWallet[]>> => Promise.resolve({ value: [] })),
    tracker: vi.fn(() => Promise.resolve({ value: TRACKER })),
  };
  const importUsHoldings = vi.fn<HoldingsService['importUsHoldings']>(() =>
    Promise.resolve({ error: null, deleted: 0 }),
  );
  const saveUsSync = vi.fn<HoldingsService['saveUsSync']>(() => Promise.resolve(null));
  const removeUsSync = vi.fn<HoldingsService['removeUsSync']>(() => Promise.resolve(null));
  const usSyncs = signal<{ portfolio_id: string }[]>([]);
  const show = vi.fn();
  const portfolios = [{ id: 'me', name: 'Me' }];
  TestBed.configureTestingModule({
    imports: [IndmoneySync],
    providers: [
      { provide: IndmoneyService, useValue: indmoney },
      {
        provide: HoldingsService,
        useValue: { importUsHoldings, saveUsSync, removeUsSync, usSyncs },
      },
      { provide: SuccessNotifications, useValue: { show } },
      {
        provide: PortfolioService,
        useValue: { active: signal(portfolios), scope: signal(null) },
      },
      {
        provide: ConnectionsService,
        useValue: {
          indmoneyAccounts: signal(clientId ? [{ id: 'i', portfolio_id: 'me' }] : []),
          indmoneyPortfolios: signal(clientId ? [{ label: 'Me', value: 'me' }] : []),
        },
      },
      { provide: BreakpointService, useValue: { isMobile: signal(false) } },
    ],
  });
  const fixture = TestBed.createComponent(IndmoneySync);
  const settle = async () => {
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const text = () => document.body.textContent?.replace(/\s+/g, ' ') ?? '';
  const button = (name: string) => {
    const found = [...document.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === name,
    );
    if (!found) throw new Error(`No button ${name}`);
    return found;
  };
  const tokenField = () => document.querySelector<HTMLInputElement>('#indmoney-token');
  const press = async (name: string) => {
    button(name).click();
    await settle();
  };
  const fill = async (id: string, value: string) => {
    const field = document.querySelector<HTMLInputElement>(`#${id}`);
    if (!field) throw new Error(`No field ${id}`);
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await settle();
  };
  const connect = async () => {
    await fill('indmoney-token', ' sample-token ');
    await press('Connect');
  };
  fixture.componentInstance.open();
  await settle();
  return {
    fixture,
    indmoney,
    importUsHoldings,
    saveUsSync,
    removeUsSync,
    usSyncs,
    show,
    settle,
    text,
    press,
    fill,
    connect,
    tokenField,
  };
}

describe('IndmoneySync', () => {
  it('asks for a token before calling INDmoney', async () => {
    const { indmoney, press, text } = await render();
    await press('Connect');
    expect(text()).toContain('Paste the access token from INDmoney.');
    expect(indmoney.profile).not.toHaveBeenCalled();
  });

  it('shows the account first, then compares it', async () => {
    const { indmoney, connect, press, text } = await render();
    await connect();
    expect(indmoney.profile.mock.calls[0][0]).toBe('sample-token');
    expect(text()).toContain('Account ending 1234 · Open');
    expect(indmoney.holdings).not.toHaveBeenCalled();

    await press('Compare');
    expect(text()).toContain('1 row compared. 0 with the same shares, 1 to review.');
    expect(text()).toContain('INDmoney has 0.5 more.');
    expect(text()).toContain('INDmoney returned no wallet, so the cash balance is unknown.');
  });

  it('shows only the status when INDmoney sends no account number', async () => {
    const { indmoney, connect, text } = await render();
    indmoney.profile.mockResolvedValueOnce({
      value: { userId: '202', accounts: [{ status: 'OPEN', ending: null }] },
    });
    await connect();
    expect(text()).toContain('INDmoney user 202');
    expect(text()).toContain('Status: Open');
  });

  it('never reads an empty or failed answer as sold holdings', async () => {
    const { indmoney, connect, press, text } = await render();
    await connect();
    indmoney.holdings.mockResolvedValueOnce({ value: [] });
    await press('Compare');
    expect(text()).toContain('This does not mean they were sold.');
    expect(text()).not.toContain('Only in tracker');

    indmoney.holdings.mockResolvedValueOnce({ error: 'INDmoney sent incomplete data.' });
    await press('Refresh');
    expect(text()).toContain('INDmoney sent incomplete data.');
    expect(text()).not.toContain('Only in tracker');
  });

  it('saves every holding beside the trades of a portfolio that has them', async () => {
    const { indmoney, importUsHoldings, saveUsSync, show, connect, press, text } = await render();
    indmoney.tracker.mockResolvedValue({ value: { ...IMPORTED, hasTrades: true } });
    const wallet = { withdrawable: 1, pendingWithdrawal: 2, blocked: 3, rewards: 4 };
    indmoney.wallets.mockResolvedValue({ value: [{ name: 'Sample', trading: 250.25, ...wallet }] });
    await connect();
    await press('Compare');
    expect(text()).toContain('Your trades are not changed.');
    expect(text()).toContain('Not in INDmoney: ZOLD');
    expect(text()).toContain('totals use $250.25');
    expect(text()).not.toContain('Import holdings');

    saveUsSync.mockResolvedValueOnce('Could not save. Try again.');
    await press('Save sync');
    expect(text()).toContain('Could not save. Try again.');
    expect(show).not.toHaveBeenCalled();
    await press('Save sync');
    expect(saveUsSync).toHaveBeenLastCalledWith(
      'me',
      [{ symbol: 'SMPL', quantity: 2.5, avg_price: 20, invested: 50 }],
      250.25,
    );
    expect(importUsHoldings).not.toHaveBeenCalled();
    expect(show).toHaveBeenCalledWith('Saved 1 holding from INDmoney for Me. Totals now use them.');
  });

  it('keeps saving a sync after the trades are gone, and keeps the balance without cash', async () => {
    const { indmoney, saveUsSync, connect, press, text } = await render();
    indmoney.tracker.mockResolvedValue({ value: { ...IMPORTED, hasSync: true } });
    await connect();
    await press('Compare');
    expect(text()).toContain('Saving leaves the wallet balance as it is.');
    await press('Save sync');
    expect(saveUsSync.mock.lastCall?.[2]).toBeNull();
  });

  it('never saves a part of the account', async () => {
    const { indmoney, connect, press, text } = await render();
    indmoney.holdings.mockResolvedValue({
      value: [HOLDING, { ...HOLDING, securityId: '100002', symbol: 'NOT A TICKER' }],
    });
    await connect();
    await press('Compare');
    expect(text()).toContain('cannot store NOT A TICKER');
    expect(text()).not.toContain('Save sync');
  });

  it('deletes a saved sync after asking', async () => {
    const { removeUsSync, usSyncs, settle, show, press, text } = await render();
    expect(text()).not.toContain('Delete');
    usSyncs.set([{ portfolio_id: 'me' }]);
    await settle();
    await press('Delete');
    expect(text()).toContain('Totals will use your trades.');
    expect(removeUsSync).not.toHaveBeenCalled();
    await press('Delete');
    expect(removeUsSync).toHaveBeenCalledWith('me');
    expect(show).toHaveBeenCalledWith(
      'Deleted the INDmoney sync for Me. Totals now use your trades.',
    );
  });

  it('imports the ticked holdings and deletes only what was chosen', async () => {
    const { indmoney, importUsHoldings, show, connect, press, settle, text } = await render();
    indmoney.tracker.mockResolvedValue({ value: IMPORTED });
    await connect();
    await press('Compare');
    expect(text()).toContain('1 holding ready to import.');
    expect(text()).toContain('Missing from INDmoney (1)');

    document.querySelector<HTMLInputElement>('app-import-check input')?.click();
    await press('Import holdings');
    expect(text()).toContain('Tick at least one holding to import.');
    expect(importUsHoldings).not.toHaveBeenCalled();

    document.querySelector<HTMLInputElement>('app-import-check input')?.click();
    importUsHoldings.mockResolvedValueOnce({ error: 'Could not save. Try again.', deleted: 0 });
    await press('Import holdings');
    expect(text()).toContain('Could not save. Try again.');
    expect(show).not.toHaveBeenCalled();

    document.querySelectorAll<HTMLElement>('.import-missing p-togglebutton')[1].click();
    await settle();
    importUsHoldings.mockResolvedValueOnce({ error: null, deleted: 1 });
    await press('Import and delete (1)');
    expect(importUsHoldings).toHaveBeenLastCalledWith(
      'me',
      [{ symbol: 'SMPL', quantity: 2.5, avg_price: 20, invested: 50 }],
      ['h2'],
      null,
    );
    expect(show).toHaveBeenCalledWith(
      'Imported 1 holding from INDmoney into Me. Deleted 1 holding.',
    );
    expect(text()).not.toContain('INDmoney user 202');
  });

  it('saves INDmoney’s trading cash as the wallet balance', async () => {
    const { indmoney, importUsHoldings, show, connect, press, text } = await render();
    const wallet = { withdrawable: 1, pendingWithdrawal: 2, blocked: 3, rewards: 4 };
    indmoney.tracker.mockResolvedValue({ value: { ...IMPORTED, cash: 300 } });
    indmoney.wallets.mockResolvedValue({
      value: [
        { name: 'Sample', trading: 200.1, ...wallet },
        { name: 'Second', trading: 50.2, ...wallet },
      ],
    });
    await connect();
    await press('Compare');
    expect(text()).toContain('Importing sets the wallet balance to $250.30');
    await press('Import holdings');
    expect(importUsHoldings.mock.lastCall?.[3]).toBe(250.3);
    expect(show).toHaveBeenCalledWith(
      'Imported 1 holding from INDmoney into Me. Wallet balance is now $250.30.',
    );
  });

  it('saves a real zero, but leaves the balance alone when the cash is unknown', async () => {
    const { indmoney, importUsHoldings, connect, press, text } = await render();
    indmoney.tracker.mockResolvedValue({ value: IMPORTED });
    indmoney.wallets.mockResolvedValueOnce({ error: 'INDmoney did not answer.' });
    await connect();
    await press('Compare');
    expect(text()).toContain('Importing leaves the wallet balance as it is.');
    const zero = { trading: 0, withdrawable: 0, pendingWithdrawal: 0, blocked: 0, rewards: 0 };
    indmoney.wallets.mockResolvedValueOnce({ value: [{ name: 'Sample', ...zero }] });
    await press('Refresh');
    expect(text()).toContain('Importing sets the wallet balance to $0.00');
    await press('Import holdings');
    expect(importUsHoldings.mock.lastCall?.[3]).toBe(0);
  });

  it('offers no import when the read failed or returned nothing', async () => {
    const { indmoney, connect, press, text } = await render();
    indmoney.tracker.mockResolvedValue({ value: IMPORTED });
    indmoney.holdings.mockResolvedValueOnce({ value: [] });
    await connect();
    await press('Compare');
    expect(text()).not.toContain('Import holdings');
    expect(text()).not.toContain('Missing from INDmoney');
    indmoney.holdings.mockResolvedValueOnce({ error: 'INDmoney sent incomplete data.' });
    await press('Refresh');
    expect(text()).not.toContain('Import holdings');
  });

  it('forgets the token and account when it closes', async () => {
    const { fixture, connect, press, settle, text, tokenField } = await render();
    await connect();
    await press('Cancel');
    fixture.componentInstance.open();
    await settle();
    expect(tokenField()?.value).toBe('');
    expect(text()).not.toContain('INDmoney user 202');
  });

  it('stops a request in progress when the page is left', async () => {
    const { fixture, indmoney, connect } = await render();
    indmoney.profile.mockReturnValueOnce(new Promise(() => undefined));
    await connect();
    const { 1: signal } = indmoney.profile.mock.calls[0];
    expect(signal.aborted).toBe(false);
    fixture.destroy();
    expect(signal.aborted).toBe(true);
  });

  it('signs in with the MPIN and code when the Client ID is saved', async () => {
    const { indmoney, fill, press, text } = await render(true);
    await press('Connect');
    expect(text()).toContain('Enter your INDmoney MPIN.');
    await fill('indmoney-mpin', '1234');
    await fill('indmoney-code', '12345');
    await press('Connect');
    expect(text()).toContain('Enter the 6-digit authenticator code.');
    expect(indmoney.signIn).not.toHaveBeenCalled();

    await fill('indmoney-code', '123 456');
    await press('Connect');
    expect(indmoney.signIn.mock.calls[0][0]).toEqual({
      portfolio: 'me',
      mpin: '1234',
      totp: '123456',
    });
    expect(indmoney.profile.mock.calls[0][0]).toBe('issued-token');
    expect(text()).toContain('INDmoney user 202');
  });

  it('clears a refused code and does not send it again', async () => {
    const { indmoney, fill, press, text } = await render(true);
    indmoney.signIn.mockResolvedValueOnce({ error: 'INDmoney did not accept the code.' });
    await fill('indmoney-mpin', '1234');
    await fill('indmoney-code', '123456');
    await press('Connect');
    expect(text()).toContain('INDmoney did not accept the code.');
    expect(document.querySelector<HTMLInputElement>('#indmoney-code')?.value).toBe('');
    await press('Connect');
    expect(indmoney.signIn).toHaveBeenCalledTimes(1);
  });

  it('keeps the new token for another try when reading the account fails', async () => {
    const { indmoney, fill, press, text, tokenField } = await render(true);
    indmoney.profile.mockResolvedValueOnce({ error: 'INDmoney is not available right now.' });
    await fill('indmoney-mpin', '1234');
    await fill('indmoney-code', '123456');
    await press('Connect');
    expect(text()).toContain('INDmoney is not available right now.');
    expect(tokenField()?.value).toBe('issued-token');
    await press('Connect');
    expect(indmoney.signIn).toHaveBeenCalledTimes(1);
    expect(text()).toContain('INDmoney user 202');
  });

  it('offers a pasted token instead, and drops what was typed', async () => {
    const { connect, fill, press, text } = await render(true);
    await fill('indmoney-mpin', '1234');
    await press('Paste an access token instead');
    await press('Use MPIN and code instead');
    expect(document.querySelector<HTMLInputElement>('#indmoney-mpin')?.value).toBe('');
    await press('Paste an access token instead');
    await connect();
    expect(text()).toContain('INDmoney user 202');
  });
});
