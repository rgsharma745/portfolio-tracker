import { DOCUMENT, Injectable, computed, effect, inject, signal } from '@angular/core';
import { SUPABASE } from '../data/supabase.client';
import { AuthService } from './auth.service';
import { PlatformVerifier, fromBase64Url, randomBytes, toBase64Url } from './platform-verifier';

export const PIN_LENGTH = 6;
export const MAX_PIN_ATTEMPTS = 5;
export const LOCK_MINUTES = [1, 2, 5, 10, 15, 30, 60] as const;
export const DEFAULT_LOCK_MINUTES = 5;

const CONFIG_KEY = 'pt.lock';
const LOCKED_KEY = 'pt.lock.locked';
const ACTIVE_KEY = 'pt.lock.active';
const PBKDF2_ITERATIONS = 600_000;
const CHECK_MS = 5_000;
/** Save activity at most this often. */
const TOUCH_MS = 1_000;
const ACTIVITY_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;

interface LockConfig {
  userId: string;
  salt: string;
  hash: string;
  iterations: number;
  minutes: number;
  /** Wrong PINs in a row. Saved, so a reload does not reset the count. */
  failed: number;
  /** WebAuthn credential of this device, when Face ID or fingerprint is on. */
  credentialId: string | null;
  /** "Forgot PIN" was chosen: drop the lock once the sign-out succeeds. */
  forgotten: boolean;
}

export type PinResult = 'ok' | 'wrong' | 'signed-out';

/**
 * Locks the screen on this device after a period without activity. The settings live in this
 * browser's localStorage, shared by its tabs. It covers the screen of an unattended device; it
 * does not encrypt the stored session (docs/SECURITY.md, "App lock").
 */
@Injectable({ providedIn: 'root' })
export class AppLockService {
  private readonly auth = inject(AuthService);
  private readonly verifier = inject(PlatformVerifier);
  private readonly document = inject(DOCUMENT);

  private readonly config = signal(readConfig());
  private readonly lockedFlag = signal(read(LOCKED_KEY) === '1');
  private readonly waiting: (() => void)[] = [];
  private lastTouch = 0;

  /** On for the signed-in user. Another user's lock on this browser does not apply. */
  readonly enabled = computed(() => {
    const userId = this.auth.user()?.id;
    return !!userId && this.config()?.userId === userId;
  });
  readonly locked = computed(() => this.enabled() && this.lockedFlag());
  readonly minutes = computed(() => this.config()?.minutes ?? DEFAULT_LOCK_MINUTES);
  readonly biometricEnabled = computed(() => this.enabled() && !!this.config()?.credentialId);
  readonly attemptsLeft = computed(() =>
    Math.max(0, MAX_PIN_ATTEMPTS - (this.config()?.failed ?? 0)),
  );

  constructor() {
    inject(SUPABASE).auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') this.afterSignOut();
    });
    effect(() => {
      if (this.locked()) return;
      for (const resolve of this.waiting.splice(0)) resolve();
    });
    this.check();

    const window = this.document.defaultView;
    for (const event of ACTIVITY_EVENTS) {
      this.document.addEventListener(event, () => this.touch(), { capture: true, passive: true });
    }
    // Timers stop while a phone sleeps or a tab is frozen, so check again on return.
    this.document.addEventListener('visibilitychange', () => this.resume());
    window?.addEventListener('pageshow', () => this.resume());
    window?.addEventListener('focus', () => this.resume());
    window?.addEventListener('storage', (event) => {
      if (event.key === null || event.key === CONFIG_KEY || event.key === LOCKED_KEY) this.sync();
    });
    window?.setInterval(() => this.check(), CHECK_MS);
  }

  /** Resolves at once, or when the app is unlocked (or signed out). */
  whenUnlocked(): Promise<void> {
    if (!this.locked()) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push(resolve));
  }

  /** Turns the lock on, or replaces the PIN and keeps the other choices. False if not saved. */
  async setPin(pin: string, minutes = this.minutes()): Promise<boolean> {
    const userId = this.auth.user()?.id;
    if (!userId) return false;
    const salt = randomBytes(16);
    const hash = await hashPin(pin, salt, PBKDF2_ITERATIONS);
    const current = this.enabled() ? this.config() : null;
    this.markActive();
    return this.saveConfig({
      userId,
      salt: toBase64Url(salt),
      hash,
      iterations: PBKDF2_ITERATIONS,
      minutes,
      failed: 0,
      credentialId: current?.credentialId ?? null,
      forgotten: false,
    });
  }

  setMinutes(minutes: number): boolean {
    return this.patch({ minutes });
  }

  /** Checks the PIN. After too many wrong ones in a row, signs out. */
  async checkPin(pin: string): Promise<PinResult> {
    this.sync();
    const config = this.config();
    if (!config || config.failed >= MAX_PIN_ATTEMPTS) return this.forceSignOut();
    // Count first: reloading during the check must not give a free attempt.
    const failed = config.failed + 1;
    this.patch({ failed });
    const hash = await hashPin(pin, fromBase64Url(config.salt), config.iterations);
    if (hash === config.hash) {
      this.patch({ failed: 0, forgotten: false });
      return 'ok';
    }
    return failed >= MAX_PIN_ATTEMPTS ? this.forceSignOut() : 'wrong';
  }

  async unlockWithPin(pin: string): Promise<PinResult> {
    const result = await this.checkPin(pin);
    if (result === 'ok') this.unlock();
    return result;
  }

  async unlockWithBiometric(): Promise<boolean> {
    const id = this.config()?.credentialId;
    if (!id || this.attemptsLeft() === 0 || !(await this.verifier.verify(id))) return false;
    this.patch({ failed: 0, forgotten: false });
    this.unlock();
    return true;
  }

  async enableBiometric(): Promise<boolean> {
    const id = await this.verifier.register(this.auth.user()?.email ?? 'Portfolio Tracker');
    return !!id && this.patch({ credentialId: id });
  }

  disableBiometric(): void {
    const id = this.config()?.credentialId;
    if (this.patch({ credentialId: null }) && id) void this.verifier.forget(id);
  }

  /** Turns the lock off. Callers check the PIN first. */
  disable(): void {
    const id = this.config()?.credentialId;
    this.clearState();
    remove(CONFIG_KEY);
    this.config.set(null);
    if (id) void this.verifier.forget(id);
  }

  lock(): void {
    if (!this.enabled()) return;
    write(LOCKED_KEY, '1');
    this.lockedFlag.set(true);
  }

  /** "Forgot PIN": sign out; signing in again by email starts without a lock. */
  async forgotPin(): Promise<void> {
    this.patch({ forgotten: true });
    await this.auth.signOut();
  }

  private async forceSignOut(): Promise<PinResult> {
    // Stay locked: if the sign-out cannot reach the server, a reload must not open the app.
    this.lock();
    await this.forgotPin();
    return 'signed-out';
  }

  /** Runs only on a real sign-out. A session that could not be read offline keeps the lock. */
  private afterSignOut(): void {
    this.sync();
    if (this.config()?.forgotten) this.disable();
    else {
      this.clearState();
      this.patch({ failed: 0 });
    }
  }

  private unlock(): void {
    this.markActive();
    remove(LOCKED_KEY);
    this.lockedFlag.set(false);
  }

  private clearState(): void {
    remove(LOCKED_KEY);
    remove(ACTIVE_KEY);
    this.lastTouch = 0;
    this.lockedFlag.set(false);
  }

  private touch(): void {
    if (!this.enabled() || this.lockedFlag()) return;
    if (Math.abs(Date.now() - this.lastTouch) < TOUCH_MS) return;
    // The first tap after a long pause must lock, not count as activity.
    if (!this.check()) this.markActive();
  }

  private markActive(): void {
    this.lastTouch = Date.now();
    write(ACTIVE_KEY, String(this.lastTouch));
  }

  private resume(): void {
    this.sync();
    this.check();
  }

  /** Locks when the time is up. Returns whether the app is locked. */
  private check(): boolean {
    const config = this.config();
    if (!config || this.lockedFlag()) return this.lockedFlag();
    const last = Number(read(ACTIVE_KEY));
    if (!last) {
      if (this.enabled()) this.markActive();
      return false;
    }
    // Absolute: a device clock moved back must not keep the app open.
    if (Math.abs(Date.now() - last) < config.minutes * 60_000) return false;
    write(LOCKED_KEY, '1');
    this.lockedFlag.set(true);
    return true;
  }

  /** Picks up changes made in other tabs. */
  private sync(): void {
    this.config.set(readConfig());
    this.lockedFlag.set(read(LOCKED_KEY) === '1');
  }

  private patch(change: Partial<LockConfig>): boolean {
    const config = this.config();
    return !!config && this.saveConfig({ ...config, ...change });
  }

  private saveConfig(config: LockConfig): boolean {
    if (!write(CONFIG_KEY, JSON.stringify(config))) return false;
    this.config.set(config);
    return true;
  }
}

async function hashPin(
  pin: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    256,
  );
  return toBase64Url(new Uint8Array(bits));
}

function readConfig(): LockConfig | null {
  try {
    const saved = JSON.parse(read(CONFIG_KEY) ?? 'null') as LockConfig | null;
    return saved?.userId && saved.salt && saved.hash ? saved : null;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Storage is unavailable, so nothing was saved.
  }
}
