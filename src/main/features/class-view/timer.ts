import { powerSaveBlocker } from 'electron';
import { PlainError } from '../../plain-error';
import { testHooks } from '../../test-hooks';
import type { Clock } from '../../vault/snapshots';

// With a second to spare: the window reckons the end by its own clock.
const MOST_MS = 90 * 60_000 + 1000;
const POLL_MS = 500;

/**
 * The moment the timer on the projector ends. Until then the app does not lock for being idle and the
 * display stays awake. It ends here by itself, whether or not the window says anything.
 */
export class ClassTimer {
  private end: number | null = null;
  private poll: NodeJS.Timeout | undefined;
  private block: number | null = null;

  constructor(private readonly clock: Clock) {}

  isRunning(): boolean {
    return this.end !== null && this.clock.now().getTime() < this.end;
  }

  endsAt(): string | null {
    return this.isRunning() ? new Date(this.end!).toISOString() : null;
  }

  /** Null for a pause or a stop. */
  set(endsAt: string | null): void {
    const end = endsAt === null ? null : new Date(endsAt).getTime();
    if (end !== null && end - this.clock.now().getTime() > MOST_MS) {
      throw new PlainError('The timer can run for up to 90 minutes.');
    }
    this.end = end;
    this.look();
  }

  // A poll, because a long timer would come late after the Mac has slept.
  private look(): void {
    clearTimeout(this.poll);
    const running = this.isRunning();
    if (running) {
      this.block ??= powerSaveBlocker.start('prevent-display-sleep');
      this.poll = setTimeout(() => this.look(), POLL_MS);
      this.poll.unref();
    } else {
      this.end = null;
      if (this.block !== null) powerSaveBlocker.stop(this.block);
      this.block = null;
    }
    if (testHooks) testHooks.powerBlocked = running;
  }
}
