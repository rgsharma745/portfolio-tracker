import { signal } from '@angular/core';

const STORAGE_KEY = 'pt.compactHoldings';

/** Phones: show holdings as short rows instead of detailed cards. Remembered on this device. */
export const compactHoldings = signal(readStored());

export function setCompactHoldings(compact: boolean): void {
  compactHoldings.set(compact);
  try {
    localStorage.setItem(STORAGE_KEY, compact ? '1' : '0');
  } catch {
    // Storage can be unavailable (private mode); the choice then lasts for this session only.
  }
}

function readStored(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
