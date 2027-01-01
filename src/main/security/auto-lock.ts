const POLL_MS = 10_000;

interface AutoLockOptions {
  getIdleSeconds(): number;
  getMinutes(): number;
  isUnlocked(): boolean;
  lock(): void;
  pollMs?: number;
}

/** Locks when the computer has sat idle for the set time, goes to sleep or has its screen locked. */
export class AutoLock {
  private timer: NodeJS.Timeout | undefined;
  /** True from a sleep or screen lock while unlocked until the vault really locks. */
  private owed = false;

  constructor(private readonly opts: AutoLockOptions) {}

  start(): void {
    this.stop();
    this.timer = setInterval(() => this.poll(), this.opts.pollMs ?? POLL_MS);
    this.timer.unref();
  }

  stop(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  // Both events mean the same here. Not only while unlocked: this also has to catch an unlock under way.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onSystemEvent(_event: 'suspend' | 'lock-screen'): void {
    if (this.opts.isUnlocked()) this.owed = true;
    this.opts.lock();
  }

  /** To be told of every lock, however it came about, so that none is owed after it. */
  onLocked(): void {
    this.owed = false;
  }

  private poll(): void {
    const { getIdleSeconds, getMinutes, isUnlocked, lock } = this.opts;
    if (isUnlocked() && (this.owed || getIdleSeconds() >= getMinutes() * 60)) lock();
  }
}
