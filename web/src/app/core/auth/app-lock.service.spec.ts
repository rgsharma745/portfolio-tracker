import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SUPABASE } from '../data/supabase.client';
import { AppLockService, MAX_PIN_ATTEMPTS } from './app-lock.service';
import { AuthService } from './auth.service';
import { PlatformVerifier } from './platform-verifier';

const PIN = '123456';
const MINUTE = 60_000;

function setup({ userId = 'u' as string | null, signOutWorks = true } = {}) {
  TestBed.resetTestingModule();
  let emit: (event: string) => void = () => undefined;
  const user = signal(userId ? { id: userId, email: 'me@example.com' } : null);
  const signOut = vi.fn(async () => {
    if (signOutWorks) emit('SIGNED_OUT');
    user.set(null);
  });
  const verifier = {
    register: vi.fn().mockResolvedValue('cred'),
    verify: vi.fn().mockResolvedValue(true),
    forget: vi.fn().mockResolvedValue(undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: { user, signOut } },
      { provide: PlatformVerifier, useValue: verifier },
      {
        provide: SUPABASE,
        useValue: { auth: { onAuthStateChange: (fn: typeof emit) => (emit = fn) } },
      },
    ],
  });
  const lock = TestBed.inject(AppLockService);
  return { lock, user, signOut, verifier, emit: (event: string) => emit(event) };
}

const tap = () => document.dispatchEvent(new Event('pointerdown'));

describe('AppLockService', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('never locks until a PIN is set', () => {
    const { lock } = setup();
    vi.advanceTimersByTime(120 * MINUTE);
    lock.lock();
    expect(lock.enabled()).toBe(false);
    expect(lock.locked()).toBe(false);
  });

  it('locks after the idle time, and activity restarts it', async () => {
    const { lock } = setup();
    await lock.setPin(PIN, 5);
    vi.advanceTimersByTime(4 * MINUTE);
    tap();
    vi.advanceTimersByTime(4 * MINUTE);
    expect(lock.locked()).toBe(false);
    vi.advanceTimersByTime(MINUTE + 5_000);
    expect(lock.locked()).toBe(true);
  });

  it('locks on the first tap after a sleep in which timers did not run', async () => {
    const { lock } = setup();
    await lock.setPin(PIN, 5);
    vi.setSystemTime(Date.now() + 6 * MINUTE);
    tap();
    expect(lock.locked()).toBe(true);
  });

  it('starts locked after being closed for longer than the idle time', async () => {
    await setup().lock.setPin(PIN, 5);
    vi.setSystemTime(Date.now() + 4 * MINUTE);
    expect(setup().lock.locked()).toBe(false);
    vi.setSystemTime(Date.now() + 6 * MINUTE);
    expect(setup().lock.locked()).toBe(true);
  });

  it('stays locked over a reload and opens with the right PIN only', async () => {
    const first = setup();
    await first.lock.setPin(PIN);
    first.lock.lock();
    const { lock } = setup();
    expect(lock.locked()).toBe(true);
    expect(await lock.unlockWithPin('000000')).toBe('wrong');
    expect(lock.locked()).toBe(true);
    expect(lock.attemptsLeft()).toBe(MAX_PIN_ATTEMPTS - 1);
    expect(await lock.unlockWithPin(PIN)).toBe('ok');
    expect(lock.locked()).toBe(false);
    expect(lock.attemptsLeft()).toBe(MAX_PIN_ATTEMPTS);
  });

  it('does not store the PIN itself', async () => {
    await setup().lock.setPin(PIN);
    expect(JSON.stringify({ ...localStorage })).not.toContain(PIN);
  });

  it('releases waiting pages when unlocked', async () => {
    const { lock } = setup();
    await expect(lock.whenUnlocked()).resolves.toBeUndefined();
    await lock.setPin(PIN);
    lock.lock();
    const released = vi.fn();
    const waiting = lock.whenUnlocked().then(released);
    await lock.unlockWithPin('000000');
    TestBed.tick();
    expect(released).not.toHaveBeenCalled();
    await lock.unlockWithPin(PIN);
    TestBed.tick();
    await waiting;
    expect(released).toHaveBeenCalled();
  });

  it('signs out and removes the lock after too many wrong PINs, counted over reloads', async () => {
    const first = setup();
    await first.lock.setPin(PIN);
    first.lock.lock();
    for (let i = 1; i < MAX_PIN_ATTEMPTS; i++) {
      expect(await setup().lock.unlockWithPin('000000')).toBe('wrong');
    }
    const last = setup();
    expect(await last.lock.unlockWithPin('000000')).toBe('signed-out');
    expect(last.signOut).toHaveBeenCalled();
    expect(setup().lock.enabled()).toBe(false);
  });

  it('stays locked when the forced sign-out cannot reach the server', async () => {
    const { lock } = setup({ signOutWorks: false });
    await lock.setPin(PIN);
    await lock.enableBiometric();
    lock.lock();
    for (let i = 0; i < MAX_PIN_ATTEMPTS; i++) await lock.unlockWithPin('000000');
    const reloaded = setup();
    expect(reloaded.lock.locked()).toBe(true);
    expect(await reloaded.lock.unlockWithBiometric()).toBe(false);
    expect(await reloaded.lock.unlockWithPin(PIN)).toBe('signed-out');
  });

  it('keeps the PIN after an ordinary sign-out but does not lock the next sign-in', async () => {
    const { lock, emit } = setup();
    await lock.setPin(PIN);
    emit('SIGNED_OUT');
    vi.setSystemTime(Date.now() + 60 * MINUTE);
    const next = setup();
    expect(next.lock.enabled()).toBe(true);
    expect(next.lock.locked()).toBe(false);
  });

  it('ignores a lock set by another user of this browser', async () => {
    const { lock } = setup();
    await lock.setPin(PIN);
    lock.lock();
    expect(setup({ userId: 'other' }).lock.locked()).toBe(false);
    expect(setup({ userId: null }).lock.locked()).toBe(false);
  });

  it('follows a lock or unlock in another tab', async () => {
    const { lock } = setup();
    await lock.setPin(PIN);
    localStorage.setItem('pt.lock.locked', '1');
    window.dispatchEvent(new StorageEvent('storage', { key: 'pt.lock.locked' }));
    expect(lock.locked()).toBe(true);
    localStorage.removeItem('pt.lock.locked');
    window.dispatchEvent(new StorageEvent('storage', { key: 'pt.lock.locked' }));
    expect(lock.locked()).toBe(false);
  });

  it('unlocks with Face ID or fingerprint only when the device confirms', async () => {
    const { lock, verifier } = setup();
    await lock.setPin(PIN);
    expect(await lock.unlockWithBiometric()).toBe(false);
    expect(await lock.enableBiometric()).toBe(true);
    lock.lock();
    verifier.verify.mockResolvedValueOnce(false);
    expect(await lock.unlockWithBiometric()).toBe(false);
    expect(lock.locked()).toBe(true);
    expect(await lock.unlockWithBiometric()).toBe(true);
    expect(lock.locked()).toBe(false);
    lock.disableBiometric();
    expect(lock.biometricEnabled()).toBe(false);
    expect(verifier.forget).toHaveBeenCalledWith('cred');
  });

  it('keeps the idle time and Face ID when the PIN changes, and turns off cleanly', async () => {
    const { lock } = setup();
    await lock.setPin(PIN);
    lock.setMinutes(15);
    await lock.enableBiometric();
    await lock.setPin('654321');
    expect(lock.minutes()).toBe(15);
    expect(lock.biometricEnabled()).toBe(true);
    expect(await lock.checkPin(PIN)).toBe('wrong');
    lock.disable();
    expect(lock.enabled()).toBe(false);
    expect(Object.keys(localStorage)).toEqual([]);
  });
});
