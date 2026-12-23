import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { closeOnBack } from './close-on-back';

@Component({ template: '' })
class Host {
  readonly first = signal(false);
  readonly second = signal(false);
  stays = false;

  constructor() {
    for (const visible of [this.first, this.second]) {
      closeOnBack(visible, () => {
        if (this.stays) return false;
        visible.set(false);
        return true;
      });
    }
  }
}

function setup() {
  history.replaceState(null, '');
  const push = vi.spyOn(history, 'pushState');
  const back = vi.spyOn(history, 'back').mockImplementation(() => undefined);
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  return { fixture, host: fixture.componentInstance, push, back };
}

/** What the browser does on Back: the page's own entry is current again. */
function pressBack() {
  history.replaceState(null, '');
  window.dispatchEvent(new PopStateEvent('popstate'));
}

describe('closeOnBack', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    history.replaceState(null, '');
  });

  it('closes the open overlay and stays on the page', () => {
    const { fixture, host, push, back } = setup();
    host.first.set(true);
    fixture.detectChanges();
    expect(push).toHaveBeenCalledTimes(1);

    pressBack();
    expect(host.first()).toBe(false);
    expect(back).not.toHaveBeenCalled();
  });

  it('closes only the top overlay, then the one below', () => {
    const { fixture, host } = setup();
    host.first.set(true);
    fixture.detectChanges();
    host.second.set(true);
    fixture.detectChanges();

    pressBack();
    fixture.detectChanges();
    expect([host.first(), host.second()]).toEqual([true, false]);
    pressBack();
    expect(host.first()).toBe(false);
  });

  it('catches the next Back too when the overlay stays open', () => {
    const { fixture, host, push } = setup();
    host.stays = true;
    host.first.set(true);
    fixture.detectChanges();

    pressBack();
    expect(host.first()).toBe(true);
    expect(push).toHaveBeenCalledTimes(2);
    host.stays = false;
    pressBack();
    expect(host.first()).toBe(false);
  });

  it('reuses the entry of an overlay closed another way, and Back passes over it', () => {
    const { fixture, host, push, back } = setup();
    for (const open of [true, false, true, false]) {
      host.first.set(open);
      fixture.detectChanges();
    }
    expect(push).toHaveBeenCalledTimes(1);

    pressBack();
    expect(back).toHaveBeenCalledTimes(1);
  });
});
