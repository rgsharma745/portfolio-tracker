import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { editFromLink } from './edit-from-link';

@Component({ template: '' })
class Page {
  readonly ids = signal<string[]>([]);
  readonly opened = signal<string[]>([]);

  constructor() {
    editFromLink((id) =>
      this.ids().includes(id) ? () => this.opened.update((all) => [...all, id]) : null,
    );
  }
}

async function visit(url: string) {
  TestBed.configureTestingModule({
    providers: [provideRouter([{ path: 'page', component: Page }])],
  });
  const harness = await RouterTestingHarness.create();
  const page = await harness.navigateByUrl(url, Page);
  const load = async (ids: string[]) => {
    page.ids.set(ids);
    harness.detectChanges();
    await harness.fixture.whenStable();
  };
  return { page, load, router: TestBed.inject(Router) };
}

describe('editFromLink', () => {
  it('waits for the row, opens it once and cleans the address', async () => {
    const { page, load, router } = await visit('/page?edit=b&tab=x');
    await load(['a']);
    expect(page.opened()).toEqual([]);

    await load(['a', 'b']);
    expect(page.opened()).toEqual(['b']);
    expect(router.url).toBe('/page?tab=x');

    await load(['b']);
    expect(page.opened()).toEqual(['b']);
  });

  it('does nothing without the parameter', async () => {
    const { page, load, router } = await visit('/page');
    await load(['a']);
    expect(page.opened()).toEqual([]);
    expect(router.url).toBe('/page');
  });
});
