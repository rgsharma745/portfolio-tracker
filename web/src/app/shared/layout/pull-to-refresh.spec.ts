import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { RefreshService } from '../../core/data/refresh.service';
import { BreakpointService } from './breakpoint.service';
import { PullToRefresh } from './pull-to-refresh';

describe('PullToRefresh', () => {
  let main: HTMLElement;
  const isMobile = signal(true);
  const busy = signal(false);

  beforeEach(() => {
    isMobile.set(true);
    busy.set(false);
    main = document.createElement('main');
    main.innerHTML = '<p>Row</p><div role="dialog"><p class="in-dialog">Form</p></div>';
    document.body.append(main);
  });
  afterEach(() => main.remove());

  function setup() {
    TestBed.configureTestingModule({
      imports: [PullToRefresh],
      providers: [
        { provide: BreakpointService, useValue: { isMobile } },
        { provide: RefreshService, useValue: { busy } },
      ],
    });
    const fixture = TestBed.createComponent(PullToRefresh);
    const refreshed = vi.fn(() => busy.set(true));
    fixture.componentInstance.refresh.subscribe(refreshed);
    fixture.detectChanges();
    const indicator = (fixture.nativeElement as HTMLElement).querySelector('.indicator')!;
    return { fixture, refreshed, indicator };
  }

  function touch(
    type: string,
    points: [number, number][],
    target: Element = main,
    cancelable = true,
  ) {
    const event = new Event(type, { bubbles: true, cancelable });
    Object.assign(event, { touches: points.map(([clientX, clientY]) => ({ clientX, clientY })) });
    target.dispatchEvent(event);
    return event;
  }

  function pull(dy: number, { dx = 0, target = main as Element } = {}) {
    touch('touchstart', [[100, 100]], target);
    const move = touch('touchmove', [[100 + dx, 100 + dy]], target);
    touch('touchend', [], target);
    return move;
  }

  it('refreshes after a long pull and spins until the data is back', () => {
    const { fixture, refreshed, indicator } = setup();
    expect(pull(150).defaultPrevented).toBe(true);
    expect(refreshed).toHaveBeenCalledTimes(1);
    fixture.detectChanges();
    expect(indicator.classList).toContain('shown');
    expect(indicator.querySelector('.pi-spin')).not.toBeNull();
    pull(150); // ignored while refreshing
    expect(refreshed).toHaveBeenCalledTimes(1);
    busy.set(false);
    fixture.detectChanges();
    expect(indicator.classList).not.toContain('shown');
  });

  it('does nothing after a short pull, or one moved back up', () => {
    const { refreshed } = setup();
    pull(60);
    touch('touchstart', [[100, 100]]);
    touch('touchmove', [[100, 300]]);
    touch('touchmove', [[100, 120]]);
    touch('touchend', []);
    expect(refreshed).not.toHaveBeenCalled();
  });

  it('leaves scrolling, sideways swipes and pinches to the page', () => {
    const { refreshed } = setup();
    expect(pull(-150).defaultPrevented).toBe(false);
    expect(pull(150, { dx: 200 }).defaultPrevented).toBe(false);
    touch('touchstart', [[100, 100]]);
    touch('touchmove', [[100, 300]], main, false);
    touch('touchend', []);
    touch('touchstart', [[100, 100]]);
    touch('touchmove', [
      [100, 300],
      [200, 300],
    ]);
    touch('touchend', []);
    expect(refreshed).not.toHaveBeenCalled();
  });

  it('ignores dialogs, scrolled lists, a cancelled touch and wider screens', () => {
    const { refreshed } = setup();
    pull(150, { target: main.querySelector('.in-dialog')! });
    pull(150, { target: document.body });
    Object.defineProperty(main, 'scrollTop', { value: 20, configurable: true });
    pull(150);
    Object.defineProperty(main, 'scrollTop', { value: 0, configurable: true });
    touch('touchstart', [[100, 100]]);
    touch('touchmove', [[100, 300]]);
    touch('touchcancel', []);
    touch('touchend', []);
    isMobile.set(false);
    pull(150);
    expect(refreshed).not.toHaveBeenCalled();
  });

  it('stops listening when destroyed', () => {
    const { fixture, refreshed } = setup();
    fixture.destroy();
    pull(150);
    expect(refreshed).not.toHaveBeenCalled();
  });
});
