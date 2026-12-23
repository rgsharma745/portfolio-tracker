import { effect, inject, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

/**
 * Opens a row's editor when the address has `?edit=<id>` (the links in Settings › Data check).
 * `find` returns how to open that row, or null while its data is still loading. The parameter
 * is dropped from the address first, so a reload or Back does not open the editor again.
 * Call in an injection context.
 */
export function editFromLink(find: (id: string) => (() => void) | null): void {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const id = route.snapshot.queryParamMap.get('edit');
  if (!id) return;
  const waiting = effect(() => {
    const open = find(id);
    if (!open) return;
    waiting.destroy();
    untracked(() => {
      void router
        .navigate([], {
          relativeTo: route,
          queryParams: { edit: null },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        })
        .then(open);
    });
  });
}
