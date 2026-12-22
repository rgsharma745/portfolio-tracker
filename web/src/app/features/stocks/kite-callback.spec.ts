import { Location } from '@angular/common';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { KitePending, KiteService } from '../../core/data/kite.service';
import { KiteCallbackPage } from './kite-callback';

@Component({ template: '<p>stocks page</p>' })
class StocksStub {}

const PENDING: KitePending = { state: 'st8', account: 'a1', portfolioId: 'p1' };
const OK = '/stocks/kite-callback?status=success&request_token=req1&account=a1&state=st8';

function setup(
  pending: KitePending | null = PENDING,
  result: { holdings: unknown[] } | { error: string } = { holdings: [{ tradingsymbol: 'SMPL' }] },
) {
  const kite = {
    accounts: signal([{ id: 'a1', label: 'First' }]),
    loadAccounts: vi.fn(() => Promise.resolve()),
    takePending: vi.fn(() => pending),
    fetchHoldings: vi.fn(() => Promise.resolve(result)),
    setHandoff: vi.fn(),
  };
  TestBed.configureTestingModule({
    providers: [
      provideRouter([
        { path: 'stocks/kite-callback', component: KiteCallbackPage },
        { path: 'stocks/india', component: StocksStub },
      ]),
      { provide: KiteService, useValue: kite },
    ],
  });
  return kite;
}

describe('KiteCallbackPage', () => {
  it('fetches the holdings and hands them to Stocks', async () => {
    const kite = setup();
    const harness = await RouterTestingHarness.create(OK);
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/stocks/india'));
    expect(kite.fetchHoldings).toHaveBeenCalledWith('a1', 'req1');
    expect(kite.setHandoff).toHaveBeenCalledWith({
      account: { id: 'a1', label: 'First' },
      portfolioId: 'p1',
      holdings: [{ tradingsymbol: 'SMPL' }],
    });
    expect(harness.routeNativeElement?.textContent).toContain('stocks page');
  });

  it('removes the request token from the address bar', async () => {
    setup(PENDING, { error: 'Zerodha is down' });
    const harness = await RouterTestingHarness.create(OK);
    harness.detectChanges();
    expect(TestBed.inject(Location).path()).toBe('/stocks/kite-callback');
  });

  it.each([
    ['a cancelled login', OK.replace('status=success', 'status=cancelled'), PENDING, /cancelled/],
    ['no login started here', OK, null, /not started from this tab/],
    ['a different state', OK.replace('state=st8', 'state=other'), PENDING, /not started/],
    ['a different account', OK.replace('account=a1', 'account=a2'), PENDING, /not started/],
    ['no request token', OK.replace('request_token=req1&', ''), PENDING, /login token/],
  ])('refuses %s without calling the Worker', async (_, url, pending, message) => {
    const kite = setup(pending);
    const harness = await RouterTestingHarness.create(url);
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(harness.routeNativeElement?.textContent).toMatch(message);
    });
    expect(kite.takePending).toHaveBeenCalledOnce();
    expect(kite.fetchHoldings).not.toHaveBeenCalled();
  });

  it('shows the Worker error and offers to try again', async () => {
    setup(PENDING, { error: 'The Zerodha login expired or was already used. Sync again.' });
    const harness = await RouterTestingHarness.create(OK);
    await vi.waitFor(() => {
      harness.detectChanges();
      expect(harness.routeNativeElement?.textContent).toContain('expired');
    });
    const retry = harness.routeNativeElement?.querySelector('button');
    retry?.click();
    await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/stocks/india?sync=kite'));
  });
});
