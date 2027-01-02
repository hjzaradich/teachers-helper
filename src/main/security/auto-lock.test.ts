import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoLock } from './auto-lock';

let idle: number;
let minutes: number;
let unlocked: boolean;
let held: boolean;
let lock: ReturnType<typeof vi.fn<() => void>>;
let auto: AutoLock;

beforeEach(() => {
  vi.useFakeTimers();
  idle = 0;
  minutes = 15;
  unlocked = true;
  held = false;
  lock = vi.fn<() => void>();
  auto = new AutoLock({ getIdleSeconds: () => idle, getMinutes: () => minutes, isUnlocked: () => unlocked, isHeld: () => held, lock });
  auto.start();
});

afterEach(() => {
  auto.stop();
  vi.useRealTimers();
});

describe('AutoLock', () => {
  it('locks once when idle time reaches the setting', () => {
    idle = 899; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(0);
    idle = 900; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(1);
  });

  it('follows a changed setting', () => {
    minutes = 5; idle = 300; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(1);
  });

  it('does nothing while already locked', () => {
    unlocked = false; idle = 5000; vi.advanceTimersByTime(10_000); expect(lock).not.toHaveBeenCalled();
  });

  it('locks at once on sleep or screen lock', () => {
    auto.onSystemEvent('suspend'); auto.onSystemEvent('lock-screen'); expect(lock).toHaveBeenCalledTimes(2);
  });

  // The vault queues it behind an unlock that is still under way, which would otherwise be left open.
  it('passes a system event on even before the vault reports unlocked', () => {
    unlocked = false; auto.onSystemEvent('suspend'); expect(lock).toHaveBeenCalledTimes(1);
  });

  // The lock stands in for one that fails: the vault stays unlocked and never reports locked.
  it('tries a failed sleep or screen lock again at the next poll, however short the idle time', () => {
    auto.onSystemEvent('suspend');
    idle = 0; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(3);
  });

  it('does not lock again after the lock happened and the vault was unlocked anew', () => {
    auto.onSystemEvent('lock-screen');
    auto.onLocked();
    idle = 0; vi.advanceTimersByTime(60_000); expect(lock).toHaveBeenCalledTimes(1);
  });

  it('owes no lock for an event that arrives while locked', () => {
    unlocked = false; auto.onSystemEvent('suspend');
    unlocked = true; vi.advanceTimersByTime(60_000); expect(lock).toHaveBeenCalledTimes(1);
  });

  it('waits with an idle lock while something holds it, and no longer', () => {
    held = true; idle = 5000; vi.advanceTimersByTime(60_000); expect(lock).not.toHaveBeenCalled();
    held = false; vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(1);
  });

  it('does not wait with a sleep or screen lock, nor with trying one again', () => {
    held = true;
    auto.onSystemEvent('suspend'); expect(lock).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000); expect(lock).toHaveBeenCalledTimes(2);
  });

  it('stops polling when stopped', () => {
    auto.stop(); idle = 5000; vi.advanceTimersByTime(60_000); expect(lock).not.toHaveBeenCalled();
  });
});
