import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IndmoneyHolding } from '../../core/calc/indmoney';
import { Answer, IndmoneyService, TrackerUsAccount } from '../../core/data/indmoney.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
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
  positions: [{ symbol: 'SMPL', quantity: '2', avgPrice: 20, invested: 40 }],
  latestTrades: new Map(),
  cash: 300,
};

async function render() {
  const indmoney = {
    profile: vi.fn<IndmoneyService['profile']>(() =>
      Promise.resolve({
        value: { userId: '202', accounts: [{ status: 'OPEN', ending: '1234' }] },
      }),
    ),
    holdings: vi.fn((): Promise<Answer<IndmoneyHolding[]>> =>
      Promise.resolve({ value: [HOLDING] }),
    ),
    wallets: vi.fn(() => Promise.resolve({ value: [] })),
    tracker: vi.fn(() => Promise.resolve({ value: TRACKER })),
  };
  const portfolios = [{ id: 'me', name: 'Me' }];
  TestBed.configureTestingModule({
    imports: [IndmoneySync],
    providers: [
      { provide: IndmoneyService, useValue: indmoney },
      {
        provide: PortfolioService,
        useValue: { active: signal(portfolios), scope: signal(null) },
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
  const connect = async () => {
    const field = tokenField();
    if (!field) throw new Error('No token field');
    field.value = ' sample-token ';
    field.dispatchEvent(new Event('input'));
    await settle();
    await press('Connect');
  };
  fixture.componentInstance.open();
  await settle();
  return { fixture, indmoney, settle, text, press, connect, tokenField };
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
});
