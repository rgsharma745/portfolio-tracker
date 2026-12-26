import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ReserveHeight } from './reserve-height.directive';

@Component({
  imports: [ReserveHeight],
  template: `<div appReserveHeight="block" [reserveWhile]="loading()"></div>`,
})
class Host {
  readonly loading = signal(true);
}

describe('ReserveHeight', () => {
  let resized: () => void;

  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          resized = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  async function open(height = 0) {
    TestBed.resetTestingModule();
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const block = (fixture.nativeElement as HTMLElement).querySelector('div')!;
    vi.spyOn(block, 'getBoundingClientRect').mockReturnValue({ height } as DOMRect);
    const load = async (loading: boolean) => {
      fixture.componentInstance.loading.set(loading);
      await fixture.whenStable();
    };
    return { block, load };
  }

  async function remember(height: number) {
    const { load } = await open(height);
    await load(false);
    resized();
  }

  it('reserves the last loaded height, only while loading', async () => {
    await remember(240);
    const { block, load } = await open();
    expect(block.style.minHeight).toBe('240px');
    await load(false);
    expect(block.style.minHeight).toBe('');
  });

  it('remembers a block that reached its size before loading ended', async () => {
    const { load } = await open(180);
    resized();
    await load(false);
    expect((await open()).block.style.minHeight).toBe('180px');
  });

  it('does not remember the height of a loading block', async () => {
    await open(90);
    resized();
    expect((await open()).block.style.minHeight).toBe('');
  });

  it('ignores a height from another window width', async () => {
    await remember(240);
    vi.stubGlobal('innerWidth', window.innerWidth + 100);
    expect((await open()).block.style.minHeight).toBe('');
  });

  it('starts again when the saved heights are damaged', async () => {
    localStorage.setItem('pt-reserved-heights', '{');
    expect((await open()).block.style.minHeight).toBe('');
  });
});
