import { localDate } from '../shared/dates';

const POLL_MS = 60_000;

interface DayWatchOptions {
  now(): Date;
  isUnlocked(): boolean;
  pollMs?: number;
}

/** Tells the features which day it is: at every unlock, and when the date changes while unlocked. */
export class DayWatch {
  private readonly listeners: ((today: string) => void)[] = [];
  private lastTold: string | undefined;
  private timer: NodeJS.Timeout | undefined;

  constructor(private readonly opts: DayWatchOptions) {}

  onDay(fn: (today: string) => void): void {
    this.listeners.push(fn);
  }

  /** To be called at every unlock, before any window hears of it. */
  unlocked(): void {
    this.tell(this.today());
  }

  /** Tells of a new day at once, without waiting for the next poll. */
  look(): void {
    if (!this.opts.isUnlocked()) return;
    const today = this.today();
    if (today !== this.lastTold) this.tell(today);
  }

  // A poll, because one long timer to midnight would come late after the Mac has slept.
  start(): void {
    this.stop();
    this.timer = setInterval(() => this.look(), this.opts.pollMs ?? POLL_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private today(): string {
    return localDate(this.opts.now());
  }

  private tell(today: string): void {
    this.lastTold = today;
    for (const listener of this.listeners) {
      try {
        listener(today);
      } catch (error) {
        // One feature that fails must not keep the others, or the unlock, from going on.
        console.error('A new day could not be handled', error);
      }
    }
  }
}
