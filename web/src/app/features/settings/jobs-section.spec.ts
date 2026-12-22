import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { JobTriggerService, TriggerNotice } from '../../core/data/job-trigger.service';
import { JobRun, MarketService } from '../../core/data/market.service';
import { RefreshService } from '../../core/data/refresh.service';
import { BreakpointService } from '../../shared/layout/breakpoint.service';
import { JobsSection } from './jobs-section';

type Width = 'mobile' | 'tablet' | 'desktop';

const navRun: JobRun = {
  id: 1,
  job: 'fetch_nav',
  status: 'success',
  message: '{"updated":7}',
  started_at: '2026-12-22T02:48:00Z',
  finished_at: '2026-12-22T02:49:00Z',
};

function setup(width: Width, load: () => Promise<void> = () => Promise.resolve()) {
  const market = {
    lastRuns: signal<Record<string, JobRun>>({}),
    error: signal<string | null>(null),
    loadJobRuns: vi.fn(load),
  };
  const trigger = {
    nextAllowedAt: signal<Record<string, string>>({}),
    pending: signal<string | null>(null),
    notices: signal<Record<string, TriggerNotice>>({}),
    load: vi.fn(() => Promise.resolve()),
    run: vi.fn(() => Promise.resolve()),
  };
  TestBed.configureTestingModule({
    imports: [JobsSection],
    providers: [
      { provide: MarketService, useValue: market },
      { provide: JobTriggerService, useValue: trigger },
      { provide: RefreshService, useValue: { tick: signal(0), track: (p: unknown) => p } },
      {
        provide: BreakpointService,
        useValue: {
          isMobile: signal(width === 'mobile'),
          isDesktop: signal(width === 'desktop'),
        },
      },
    ],
  });
  const fixture = TestBed.createComponent(JobsSection);
  const el = fixture.nativeElement as HTMLElement;
  const job = (name: string) => el.querySelector<HTMLElement>(`[data-testid="job-${name}"]`)!;
  return { fixture, el, job, market, trigger };
}

describe('JobsSection', () => {
  it.each<Width>(['mobile', 'tablet', 'desktop'])(
    'shows status, time and result of each job on %s',
    async (width) => {
      const { fixture, el, job, market } = setup(width);
      market.lastRuns.set({
        fetch_nav: navRun,
        snapshot: { ...navRun, id: 2, job: 'snapshot', status: 'error', message: 'Timed out' },
      });
      await fixture.whenStable();
      expect(el.querySelectorAll('[data-testid^="job-"]')).toHaveLength(6);
      expect(job('fetch_nav').textContent).toContain('Succeeded');
      expect(job('fetch_nav').textContent).toContain('7 updated');
      expect(job('fetch_nav').textContent?.match(/22 Dec 2026/g)).toHaveLength(1);
      expect(job('snapshot').textContent).toContain('Failed');
      expect(job('snapshot').textContent).toContain('Timed out');
      expect(job('backup').textContent).toContain('No recent run');
    },
  );

  it('keeps the focus on Run now when the runs reload', async () => {
    const { fixture, job, market } = setup('desktop');
    await fixture.whenStable();
    document.body.append(fixture.nativeElement);
    const button = job('fetch_nav').querySelector('button')!;
    button.focus();
    market.lastRuns.set({ fetch_nav: navRun });
    await fixture.whenStable();
    expect(job('fetch_nav').textContent).toContain('7 updated');
    expect(document.activeElement).toBe(button);
  });

  it('does not claim there was no run while loading or after a failed load', async () => {
    let finish!: () => void;
    const { fixture, job, market } = setup(
      'desktop',
      () => new Promise<void>((resolve) => (finish = resolve)),
    );
    await fixture.whenStable();
    expect(job('backup').textContent).toContain('Loading…');
    market.error.set('Could not load job runs.');
    finish();
    await vi.waitFor(async () => {
      await fixture.whenStable();
      expect(job('backup').textContent).toContain('Not available');
    });
  });

  it('runs only NAVs and prices, and locks a job until it is available again', async () => {
    const { fixture, job, trigger } = setup('desktop');
    await fixture.whenStable();
    expect(job('snapshot').querySelector('button')).toBeNull();
    const button = job('fetch_nav').querySelector('button')!;
    button.click();
    expect(trigger.run).toHaveBeenCalledExactlyOnceWith('fetch_nav');

    trigger.nextAllowedAt.set({ fetch_nav: '2026-12-22T09:30:00Z' });
    trigger.notices.set({
      fetch_nav: { kind: 'success', text: 'Started.', runUrl: 'https://github.com/o/r/runs/1' },
    });
    await fixture.whenStable();
    expect(button.disabled).toBe(true);
    expect(job('fetch_nav').textContent).toContain('Available again at');
    expect(job('fetch_nav').querySelector('[role="status"]')?.textContent).toContain('Started.');
    expect(job('fetch_nav').querySelector('a')?.getAttribute('href')).toBe(
      'https://github.com/o/r/runs/1',
    );
    expect(job('fetch_prices').querySelector('button')!.disabled).toBe(false);
  });
});
