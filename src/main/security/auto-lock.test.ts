import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutoLock } from './auto-lock';

let idle: number;
let minutes: number;
let unlocked: boolean;
let lock: ReturnType<typeof vi.fn<() => void>>;
let auto: AutoLock;

beforeEach(() => {
  vi.useFakeTimers();
  idle = 0;
  minutes = 15;
  unlocked = true;
  lock = vi.fn<() => void>();
  auto = new AutoLock({ getIdleSeconds: () => idle, getMinutes: () => minutes, isUnlocked: () => unlocked, lock });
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

  it('stops polling when stopped', () => {
    auto.stop(); idle = 5000; vi.advanceTimersByTime(60_000); expect(lock).not.toHaveBeenCalled();
  });
});
