import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BreakpointService } from './breakpoint.service';

describe('BreakpointService', () => {
  it('tracks mobile, tablet, and desktop widths across resize events', () => {
    let listener: (() => void) | undefined;
    const fakeView = {
      innerWidth: 390,
      addEventListener: (_event: string, fn: () => void) => {
        listener = fn;
      },
    };
    TestBed.configureTestingModule({
      providers: [{ provide: DOCUMENT, useValue: { defaultView: fakeView } }],
    });
    const service = TestBed.inject(BreakpointService);
    expect(service.isMobile()).toBe(true);
    expect(service.isTablet()).toBe(false);
    expect(service.isDesktop()).toBe(false);

    fakeView.innerWidth = 800;
    listener?.();
    expect(service.isMobile()).toBe(false);
    expect(service.isTablet()).toBe(true);
    expect(service.isDesktop()).toBe(false);

    fakeView.innerWidth = 1280;
    listener?.();
    expect(service.isDesktop()).toBe(true);
  });
});
