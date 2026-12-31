import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, signal, viewChild } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CamsService, CamsSync } from '../../core/data/cams.service';
import { ConnectionsService } from '../../core/data/connections.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { MfTransactionsService } from '../../core/data/mf-transactions.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { camsStatus } from './cams-status';
import { CamsSyncPanel } from './cams-sync';

const NOW = Date.parse('2026-11-04T10:00:00Z');
const minutesAgo = (n: number) => new Date(NOW - n * 60_000).toISOString();
const sync = (values: Partial<CamsSync> = {}): CamsSync => ({
  id: 's1',
  portfolio_id: 'me',
  request_id: 'r1',
  runner: 'github',
  from_date: '2024-01-01',
  to_date: '2026-11-04',
  status: 'waiting',
  message: null,
  started_at: minutesAgo(5),
  ...values,
});

/** Places the cards as the Mutual funds page does. */
@Component({
  imports: [CamsSyncPanel, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<app-cams-sync #panel /> <ng-container [ngTemplateOutlet]="panel.cards() ?? null" />`,
})
class Host {
  readonly panel = viewChild.required(CamsSyncPanel);
}

function render(
  options: {
    syncs?: CamsSync[];
    scope?: string | null;
    imported?: boolean;
    connected?: string[];
  } = {},
) {
  const cams = {
    syncs: signal(options.syncs ?? []),
    lastSyncs: signal({}),
    now: signal(NOW),
    start: vi.fn(() => Promise.resolve<string | null>(null)),
    awaitStatement: vi.fn(() => Promise.resolve<string | null>(null)),
    check: vi.fn(() => Promise.resolve<string | null>(null)),
    loadPreview: vi.fn(() => Promise.resolve({ error: 'Not available.' })),
    importSync: vi.fn(),
  };
  const all = [
    { id: 'me', name: 'Me', is_active: true },
    { id: 'family', name: 'Family', is_active: true },
  ];
  const scope = options.scope === undefined ? 'me' : options.scope;
  const connected = (options.connected ?? all.map(({ id }) => id))
    .filter((id) => scope === null || id === scope)
    .map((id) => ({ label: id, value: id }));
  TestBed.configureTestingModule({
    imports: [Host],
    providers: [
      { provide: CamsService, useValue: cams },
      { provide: ConnectionsService, useValue: { camsPortfolios: signal(connected) } },
      { provide: HoldingsService, useValue: { mf: signal([]) } },
      {
        provide: PortfolioService,
        useValue: {
          portfolios: signal(all),
          active: signal(all),
          scope: signal(scope),
        },
      },
      {
        provide: MfTransactionsService,
        useValue: {
          loaded: signal(true),
          transactions: signal(options.imported ? [{ portfolio_id: 'me' }] : []),
        },
      },
      { provide: BreakpointService, useValue: { isMobile: signal(false) } },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  const el = fixture.nativeElement as HTMLElement;
  const button = (name: string, root: ParentNode = document) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>('button')).find(
      (b) => b.textContent.trim() === name,
    );
  /** Leaves the CAMS form to the job; by default the owner fills it in. */
  const requestForMe = () =>
    fixture.componentInstance.panel()['startDialog'].set('method', 'automatic');
  return { fixture, el, cams, button, requestForMe };
}

describe('CamsSyncPanel', () => {
  beforeEach(() => localStorage.clear());

  it('shows nothing for an imported sync', async () => {
    const { fixture, el } = render({ syncs: [sync({ status: 'imported' })] });
    await fixture.whenStable();
    expect(el.querySelector('.cams-status')).toBeNull();
  });

  it('shows the card only for the portfolio the statement is for', async () => {
    for (const [scope, shown] of [
      ['me', true],
      ['family', false],
      [null, false],
    ] as const) {
      const { fixture, el } = render({ syncs: [sync()], scope });
      await fixture.whenStable();
      expect(el.querySelector('.cams-status') !== null).toBe(shown);
      TestBed.resetTestingModule();
    }
  });

  it('offers to sync again only while the portfolio is connected', async () => {
    const failed = sync({ status: 'failed' });
    const { fixture, el, button } = render({ syncs: [failed], connected: ['family'] });
    await fixture.whenStable();
    expect(el.querySelector('.cams-status')).not.toBeNull();
    expect(button('Sync again', el)).toBeUndefined();
  });

  it('asks for a portfolio under All, and follows its last sync', async () => {
    const { fixture, cams, button } = render({
      scope: null,
      syncs: [sync({ portfolio_id: 'family', status: 'imported', runner: 'server' })],
    });
    const panel = fixture.componentInstance.panel();
    panel.open();
    await fixture.whenStable();
    button('Look for the email')?.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('Choose a portfolio.');
    expect(cams.awaitStatement).not.toHaveBeenCalled();

    panel['selectPortfolio']('family');
    await fixture.whenStable();
    expect(panel['startDialog'].form()).toMatchObject({ portfolioId: 'family', runner: 'server' });
    expect(document.body.textContent).not.toContain('Choose a portfolio.');
  });

  it('waits for a statement the owner requests, right after a failed sync', async () => {
    const failed = sync({ status: 'failed', started_at: minutesAgo(1) });
    const { fixture, cams, button } = render({ syncs: [failed] });
    const panel = fixture.componentInstance.panel();
    panel.open(failed);
    await fixture.whenStable();
    const link = document.querySelector<HTMLAnchorElement>('.cams-manual a');
    expect(link?.href).toMatch(/^https:\/\/www\.camsonline\.com\//);

    panel['startDialog'].set('toDate', '2023-12-31');
    button('Look for the email')?.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('on or after the start date');
    expect(cams.awaitStatement).not.toHaveBeenCalled();

    panel['startDialog'].set('toDate', '2024-06-30');
    button('Look for the email')?.click();
    await fixture.whenStable();
    expect(cams.awaitStatement).toHaveBeenCalledWith('me', '2024-01-01', '2024-06-30', 'github');
    expect(cams.start).not.toHaveBeenCalled();
  });

  it('shows the CAMS form help and the end date only when the owner requests', async () => {
    const { fixture, button, requestForMe } = render();
    fixture.componentInstance.panel().open();
    await fixture.whenStable();
    expect(document.getElementById('cams-to')).not.toBeNull();
    requestForMe();
    await fixture.whenStable();
    expect(document.getElementById('cams-to')).toBeNull();
    expect(document.querySelector('.cams-manual')).toBeNull();
    expect(button('Request statement')).toBeDefined();
  });

  it('starts from an earlier sync with its portfolio and date', async () => {
    const { fixture, cams, button, requestForMe } = render({
      syncs: [sync({ status: 'failed', message: 'CAMS refused.', started_at: minutesAgo(40) })],
    });
    await fixture.whenStable();
    expect(fixture.nativeElement.textContent).toContain('CAMS refused.');
    button('Sync again')?.click();
    await fixture.whenStable();
    requestForMe();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('no imported transactions yet');
    button('Request statement')?.click();
    await fixture.whenStable();
    expect(cams.start).toHaveBeenCalledWith('me', '2024-01-01', 'github');
  });

  it("runs again where the portfolio's last sync ran", async () => {
    const failed = sync({ status: 'failed', runner: 'server', started_at: minutesAgo(40) });
    const { fixture, cams, button, requestForMe } = render({ syncs: [failed] });
    fixture.componentInstance.panel().open(failed);
    await fixture.whenStable();
    requestForMe();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('when your server next checks');
    button('Request statement')?.click();
    await fixture.whenStable();
    expect(cams.start).toHaveBeenCalledWith('me', '2024-01-01', 'server');
  });

  it('holds back within 30 minutes', async () => {
    const failed = sync({ status: 'failed' });
    const { fixture, cams, button, requestForMe } = render({ syncs: [failed], imported: true });
    fixture.componentInstance.panel().open(failed);
    await fixture.whenStable();
    requestForMe();
    await fixture.whenStable();
    button('Request statement')?.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('synced recently');
    expect(cams.start).not.toHaveBeenCalled();
  });

  it('looks for an awaited email before asking CAMS again', async () => {
    const awaited = sync({ started_at: minutesAgo(16) });
    const { fixture, cams, button } = render({ syncs: [awaited] });
    fixture.componentInstance.panel().open(awaited);
    await fixture.whenStable();
    expect(document.getElementById('cams-from')).toBeNull();
    button('Check for the email')?.click();
    await fixture.whenStable();
    expect(cams.check).toHaveBeenCalledWith('me');
    expect(cams.start).not.toHaveBeenCalled();
  });

  it('asks CAMS again for an awaited statement only when told to, and after 30 minutes', async () => {
    const awaited = sync({ started_at: minutesAgo(16) });
    const { fixture, cams, button, requestForMe } = render({ syncs: [awaited] });
    fixture.componentInstance.panel().open(awaited);
    await fixture.whenStable();
    document.getElementById('cams-replace')?.click();
    await fixture.whenStable();
    requestForMe();
    await fixture.whenStable();
    button('Request statement')?.click();
    await fixture.whenStable();
    expect(document.body.textContent).toContain('synced recently');
    expect(cams.start).not.toHaveBeenCalled();

    cams.syncs.set([sync({ started_at: minutesAgo(31) })]);
    await fixture.whenStable();
    button('Request statement')?.click();
    await fixture.whenStable();
    expect(cams.start).toHaveBeenCalledWith('me', '2024-01-01', 'github');
    expect(cams.check).not.toHaveBeenCalled();
  });

  it('shows why a check or a review did not work', async () => {
    const { fixture, el, cams, button } = render({ syncs: [sync({ started_at: minutesAgo(16) })] });
    cams.check.mockResolvedValue('Could not reach the server. Try again.');
    await fixture.whenStable();
    button('Check again', el)?.click();
    await fixture.whenStable();
    expect(cams.check).toHaveBeenCalledWith('me');
    expect(el.textContent).toContain('Could not reach the server.');

    cams.syncs.set([sync({ status: 'ready' })]);
    await fixture.whenStable();
    button('Review import', el)?.click();
    await fixture.whenStable();
    expect(el.textContent).toContain('Not available.');
  });

  it('remembers a dismissed failure, but shows the next one', async () => {
    const { fixture, el, cams, button } = render({ syncs: [sync({ status: 'failed' })] });
    await fixture.whenStable();
    button('Dismiss', el)?.click();
    await fixture.whenStable();
    expect(el.querySelector('.cams-status')).toBeNull();
    expect(localStorage.getItem('cams-sync-dismissed')).toBe('["r1"]');
    cams.syncs.set([sync({ status: 'failed', request_id: 'r2' })]);
    await fixture.whenStable();
    expect(el.querySelector('.cams-status')).not.toBeNull();
  });
});

describe('camsStatus', () => {
  it.each([
    [sync({ status: 'queued' }), 'Requesting the statement from CAMS', null],
    [
      sync({ status: 'requesting', started_at: minutesAgo(21) }),
      'The CAMS sync did not finish',
      'sync',
    ],
    [sync({ status: 'queued', runner: 'server' }), 'Waiting for your server', null],
    [
      sync({ status: 'queued', runner: 'server', started_at: minutesAgo(15) }),
      'Your server has not started the sync',
      'sync',
    ],
    [sync({ status: 'requesting', runner: 'server' }), 'Requesting the statement from CAMS', null],
    [sync(), 'Waiting for the CAMS email', null],
    [sync({ started_at: minutesAgo(16) }), 'Waiting for the CAMS email', 'check'],
    [sync({ status: 'ready' }), 'Statement ready', 'review'],
    [sync({ status: 'failed' }), 'The CAMS sync failed', 'sync'],
  ])('describes each state (%#)', (row, title, action) => {
    expect(camsStatus(row, NOW)).toMatchObject({ title, action });
  });

  it('says where to look when a sync did not finish', () => {
    const stopped = { status: 'requesting', started_at: minutesAgo(21) };
    expect(camsStatus(sync(stopped), NOW)?.detail).toContain('run in GitHub');
    expect(camsStatus(sync({ ...stopped, runner: 'server' }), NOW)?.detail).toContain(
      'your server',
    );
  });
});
