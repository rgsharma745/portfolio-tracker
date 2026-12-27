import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { FaEntity, FaIssue } from '../../core/calc/schedule-fa';
import { DividendsService } from '../../core/data/dividends.service';
import { EquityService } from '../../core/data/equity.service';
import { HoldingsService } from '../../core/data/holdings.service';
import { JobTriggerService } from '../../core/data/job-trigger.service';
import { PortfolioService } from '../../core/data/portfolio.service';
import { RefreshService } from '../../core/data/refresh.service';
import { ScheduleFaService } from '../../core/data/schedule-fa.service';
import type { ListFilter } from '../../shared/ui/list-filters';
import { ScheduleFaPage } from './schedule-fa-page';

const YEAR = new Date().getFullYear() - 1;

interface TestApi {
  year(): number | null;
  years(): number[];
  visible(): { entity: FaEntity; incomplete: boolean; closing: number | null }[];
  issues(): FaIssue[];
  confirming(): boolean;
  fields(): { key: string; placeholder: string }[];
  dialog: { form(): Record<string, string>; set(key: string, value: string): void };
  filters(): ListFilter[];
  totals(): { count: number; closing: number | null };
  step(by: number): void;
  edit(entity: FaEntity): void;
  save(): void;
  canUseDefaults(): boolean;
  useDefaults(): void;
  acceptAllDefaults(): Promise<void>;
  acceptError(): string | null;
  download(): void;
  saveCsv(): void;
}

function setup({
  scope = 'p1' as string | null,
  close = 130 as number | null,
  priceDay = '12-31',
  withRsu = false,
  sales = [] as string[],
} = {}) {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      unobserve = vi.fn();
      disconnect = vi.fn();
    },
  );
  const files: Blob[] = [];
  vi.spyOn(URL, 'createObjectURL').mockImplementation((file) => {
    files.push(file as Blob);
    return 'blob:test';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue();
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockReturnValue();
  const people = [
    { id: 'p1', name: 'Me' },
    { id: 'p2', name: 'Wife' },
  ];
  const prices = signal<unknown>(null);
  const saveDetails = vi.fn().mockResolvedValue(null);
  const setScope = vi.fn();
  const run = vi.fn();
  const rates = Object.fromEntries(
    ['01-02', '12-31'].flatMap((day) => [
      [`${YEAR + 1}-${day}`, 80],
      [`${YEAR}-${day}`, 80],
      [`${YEAR - 1}-${day}`, 80],
    ]),
  );
  const base = { loaded: signal(true), error: signal(null), load: vi.fn().mockResolvedValue(null) };
  TestBed.configureTestingModule({
    imports: [ScheduleFaPage],
    providers: [
      provideRouter([]),
      {
        provide: ScheduleFaService,
        useValue: {
          ...base,
          ledger: signal({
            trades: [
              {
                portfolio_id: 'p1',
                symbol: 'SMPL',
                entry_date: `${YEAR - 1}-01-02`,
                sequence_no: 0,
                side: 'buy',
                quantity: 2,
                amount: 200,
              },
              ...sales.map((day, i) => ({
                portfolio_id: 'p1',
                symbol: 'SMPL',
                entry_date: `${YEAR}-${day}`,
                sequence_no: i + 1,
                side: 'sell',
                quantity: 1,
                amount: 120,
              })),
            ],
            adjustments: [],
            companies: new Map(),
            rates: [YEAR - 1, YEAR, YEAR + 1].map((year) => ({
              year,
              source: 'sbi',
              rates: Object.fromEntries(
                Object.entries(rates).filter(([date]) => date.startsWith(String(year))),
              ),
            })),
          }),
          prices,
          loadPrices: (year: number) => {
            const closes = close === null ? {} : { [`${year}-${priceDay}`]: close };
            prices.set({
              year,
              rows: [
                {
                  symbol: 'SMPL',
                  year,
                  closes,
                  splits: [],
                  name: 'Sample Networks',
                  instrument_type: 'EQUITY',
                  updated_at: new Date().toISOString(),
                },
              ],
            });
          },
          saveDetails,
        },
      },
      {
        provide: EquityService,
        useValue: {
          ...base,
          ledger: signal({
            securities: withRsu
              ? [
                  {
                    id: 's1',
                    name: 'Sample Employer',
                    market: 'US',
                    symbol: 'SMPL',
                    currency: 'USD',
                  },
                ]
              : [],
            grants: withRsu ? [{ id: 'g1', portfolio_id: 'p1', security_id: 's1' }] : [],
            events: withRsu
              ? [
                  {
                    id: 'e1',
                    portfolio_id: 'p1',
                    grant_id: 'g1',
                    kind: 'vest',
                    occurred_on: `${YEAR}-01-02`,
                    allotted_on: `${YEAR}-01-02`,
                    quantity: 1,
                    tax_units: 0,
                    fmv: 100,
                    currency: 'USD',
                  },
                ]
              : [],
            wallets: [],
            purchases: [],
            saleDetails: [],
          }),
        },
      },
      { provide: DividendsService, useValue: { ...base, entries: signal([]) } },
      { provide: HoldingsService, useValue: { ...base, legacyUs: signal([]) } },
      {
        provide: PortfolioService,
        useValue: {
          loaded: signal(true),
          active: signal(people),
          scope: signal(scope),
          setScope,
        },
      },
      {
        provide: RefreshService,
        useValue: { tick: signal(0), track: vi.fn(), refresh: vi.fn() },
      },
      {
        provide: JobTriggerService,
        useValue: {
          load: vi.fn(),
          run,
          pending: signal(null),
          notices: signal({}),
          nextAllowedAt: signal({}),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(ScheduleFaPage);
  fixture.detectChanges();
  TestBed.tick();
  fixture.detectChanges();
  return {
    host: fixture.nativeElement as HTMLElement,
    page: fixture.componentInstance as unknown as TestApi,
    files,
    click,
    fixture,
    saveDetails,
    setScope,
  };
}

describe('ScheduleFaPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('asks for one portfolio when all are in scope', () => {
    const { host, setScope } = setup({ scope: null });
    expect(host.textContent).toContain('Choose a portfolio');
    const wife = [...host.querySelectorAll('button')].find((b) => b.textContent?.includes('Wife'));
    wife!.click();
    expect(setScope).toHaveBeenCalledWith('p2');
  });

  it('has nothing to report for a portfolio without foreign shares', () => {
    const { host, page } = setup({ scope: 'p2' });
    expect(page.year()).toBeNull();
    expect(host.textContent).toContain('Nothing to report yet');
  });

  it('opens on the last completed year and downloads a complete file at once', async () => {
    const { page, files, click } = setup();
    expect(page.years()).toEqual([YEAR + 1, YEAR, YEAR - 1]);
    expect(page.year()).toBe(YEAR);
    expect(page.visible()[0]).toMatchObject({ incomplete: false, closing: 2 * 130 * 80 });
    page.download();
    expect(page.confirming()).toBe(false);
    expect((click.mock.contexts[0] as HTMLAnchorElement).download).toBe(
      `schedule-fa-${YEAR}-me.csv`,
    );
    expect(await files[0].text()).toContain(',Sample Networks,USA,99999,Company,');
    page.step(-1);
    expect(page.year()).toBe(YEAR - 1);
  });

  it('shows the date of the peak value under it, and none without a peak', () => {
    const peakCell = (host: HTMLElement) =>
      host.querySelectorAll('tbody tr td')[3].textContent?.trim();
    expect(peakCell(setup().host)).toMatch(new RegExp(`20,800.*31 Dec ${YEAR}$`));
    TestBed.resetTestingModule();
    expect(peakCell(setup({ close: null }).host)).toBe('—');
  });

  it('shows when the holding was sold under the proceeds', () => {
    const proceedsCell = (sales: string[]) => {
      TestBed.resetTestingModule();
      const { host } = setup({ sales });
      return host.querySelectorAll('tbody tr td')[6].textContent?.trim();
    };
    expect(proceedsCell([])).toBe('₹0');
    expect(proceedsCell(['01-02'])).toMatch(new RegExp(`9,600\\s*2 Jan ${YEAR}$`));
    expect(proceedsCell(['01-02', '12-31'])).toMatch(
      new RegExp(`19,200\\s*2 dates, last 31 Dec ${YEAR}$`),
    );
  });

  it('downloads the running year without closing balances, and without asking', async () => {
    // Prices a day into the year; the fake close for 31 December does not exist yet.
    const { page, host, files, fixture } = setup({ priceDay: '01-01' });
    page.step(1);
    TestBed.tick();
    fixture.detectChanges();
    expect(page.year()).toBe(YEAR + 1);
    expect(host.textContent).toContain('The year is still running.');
    expect(page.visible()[0]).toMatchObject({ incomplete: false, closing: null });
    page.download();
    expect(page.confirming()).toBe(false);
    expect(await files[0].text()).toMatch(/,\d+,\d+,,0,0\r\n$/);
  });

  it('filters by type, with totals, but always downloads every holding', async () => {
    const { page, files } = setup({ withRsu: true });
    const type = () => page.filters()[0];
    expect(
      type()
        .options({})
        .map((choice) => choice.label),
    ).toEqual(['All types', 'Stocks', 'RSU']);
    expect(page.totals()).toMatchObject({ count: 2, closing: 3 * 130 * 80 });
    // Every type ticked is the same as no filter
    type().multi!.apply(['RSU', 'Stock']);
    expect(type().multi!.picked).toEqual([]);
    expect(page.totals().count).toBe(2);
    type().multi!.apply(['RSU']);
    expect(type().multi!.picked).toEqual(['RSU']);
    expect(page.visible()).toHaveLength(1);
    expect(page.totals()).toMatchObject({ count: 1, closing: 130 * 80 });
    page.download();
    expect((await files[0].text()).trimEnd().split('\r\n')).toHaveLength(3);
    // The vest was a year later; the choice stays while stepping back
    page.step(-1);
    TestBed.tick();
    expect(page.totals().count).toBe(0);
    page.step(1);
    TestBed.tick();
    expect(page.totals().count).toBe(1);
  });

  it('offers no filter for a single type', () => {
    expect(setup().page.filters()).toEqual([]);
  });

  it('asks before downloading empty cells', () => {
    const { page, files } = setup({ close: null });
    expect(page.visible()[0].incomplete).toBe(true);
    page.download();
    expect(page.confirming()).toBe(true);
    expect(files).toHaveLength(0);
    page.saveCsv();
    expect(files).toHaveLength(1);
  });

  it('fills in the defaults, keeping what was typed', () => {
    const { page, saveDetails } = setup();
    page.edit(page.visible()[0].entity);
    page.dialog.set('address', '1 Sample Street');
    expect(page.canUseDefaults()).toBe(true);
    page.useDefaults();
    expect(page.dialog.form()).toEqual({
      name: 'Sample Networks',
      country_name: 'United States of America',
      country_code: '2',
      address: '1 Sample Street',
      zip_code: '99999',
      entity_nature: 'Company',
    });
    expect(page.canUseDefaults()).toBe(false);
    expect(saveDetails).not.toHaveBeenCalled();
  });

  it('accepts the defaults of every company at once', async () => {
    const { page, saveDetails } = setup({ withRsu: true });
    await page.acceptAllDefaults();
    const accepted = {
      name: null,
      country_name: 'United States of America',
      country_code: '2',
      address: 'USA',
      zip_code: '99999',
      entity_nature: null,
    };
    expect(saveDetails).toHaveBeenCalledTimes(2);
    expect(saveDetails).toHaveBeenCalledWith({ kind: 'ticker', symbol: 'SMPL' }, accepted);
    expect(saveDetails).toHaveBeenCalledWith(
      { kind: 'employer', id: 's1' },
      expect.objectContaining({ address: 'USA', entity_nature: null }),
    );
    expect(page.acceptError()).toBeNull();
  });

  it('says when the defaults could not be accepted', async () => {
    const { page, saveDetails } = setup();
    saveDetails.mockResolvedValueOnce('No connection.');
    await page.acceptAllDefaults();
    expect(page.acceptError()).toBe('No connection.');
    saveDetails.mockRejectedValueOnce(new Error('offline'));
    await page.acceptAllDefaults();
    expect(page.acceptError()).toContain('Could not accept the defaults.');
  });

  it('shows defaults as placeholders and saves only what was typed', async () => {
    const { page, saveDetails } = setup();
    page.edit(page.visible()[0].entity);
    expect(page.dialog.form()['address']).toBe('');
    expect(page.fields().find((f) => f.key === 'address')?.placeholder).toBe('USA');
    page.dialog.set('address', ' 1 Sample Street ');
    page.save();
    await vi.waitFor(() => expect(saveDetails).toHaveBeenCalled());
    expect(saveDetails).toHaveBeenCalledWith(
      { kind: 'ticker', symbol: 'SMPL' },
      {
        name: null,
        country_name: null,
        country_code: null,
        address: '1 Sample Street',
        zip_code: null,
        entity_nature: null,
      },
    );
  });
});
