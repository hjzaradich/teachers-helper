import { readFile } from 'node:fs/promises';
import { writeFileAtomic } from './atomic-write';
import type { Snapshots } from './snapshots';

const DEFAULT_DELAY_MS = 200;
const RETRY_MS = 5000;

export interface PersistenceOptions {
  vaultPath: string;
  snapshots: Snapshots;
  encrypt(bytes: Uint8Array): Buffer;
  delayMs?: number;
  onError(e: Error): void;
  onSaved?(): void;
}

/** Decides when the data file is written. Saves run one at a time, in the order asked for. */
export class Persistence {
  /** Gives the newest data, when the data file does not hold it and no write in flight has taken it. */
  private unsaved: (() => Uint8Array) | undefined;
  private writing = false;
  private lastSave: Promise<void> = Promise.resolve();
  private timer: NodeJS.Timeout | undefined;
  private waitingToRetry = false;

  constructor(private readonly options: PersistenceOptions) {}

  /** True while there is a change that is not in the data file yet. */
  get pending(): boolean {
    return this.writing || this.unsaved !== undefined;
  }

  markDirty(getBytes: () => Uint8Array): void {
    this.unsaved = getBytes;
    if (this.waitingToRetry) {
      this.clearTimer();
      // Not in this call: the caller may still be in the middle of its change.
      this.startTimer(0);
    } else if (!this.timer) {
      this.startTimer(this.options.delayMs ?? DEFAULT_DELAY_MS);
    }
  }

  /** Resolves once every change made before the call is in the data file. */
  flush(opts: { snapshot?: boolean } = {}): Promise<void> {
    const save = this.lastSave.then(() => this.save(opts.snapshot ?? false));
    this.lastSave = save.catch(() => {});
    return save;
  }

  /** Runs a step that replaces the data file itself. No save runs meanwhile, and later ones wait for it. */
  alone<T>(step: () => Promise<T>): Promise<T> {
    const result = this.lastSave.then(step);
    this.lastSave = result.then(
      () => {},
      () => {},
    );
    return result;
  }

  private async save(forceSnapshot: boolean): Promise<void> {
    this.clearTimer();
    if (this.unsaved) {
      const encrypted = await this.writeVault(this.unsaved);
      await this.snapshot(() => encrypted, forceSnapshot);
    } else if (forceSnapshot) {
      await this.snapshot(() => this.readVault(), true);
    }
  }

  private async writeVault(getBytes: () => Uint8Array): Promise<Buffer> {
    this.unsaved = undefined;
    this.writing = true;
    let encrypted: Buffer;
    try {
      encrypted = this.options.encrypt(getBytes());
      await writeFileAtomic(this.options.vaultPath, encrypted);
    } catch (error) {
      this.writing = false;
      // A change made during the write is newer, so it stays.
      this.unsaved ??= getBytes;
      if (!this.timer) {
        this.startTimer(RETRY_MS);
        this.waitingToRetry = true;
      }
      this.options.onError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    this.writing = false;
    // Not awaited: an onSaved that waits for flush() would wait for itself.
    try {
      this.options.onSaved?.();
    } catch (error) {
      console.error('The step after a save failed', error);
    }
    return encrypted;
  }

  // The data file is already safe here, so nothing in this step may fail the save.
  private async snapshot(getEncrypted: () => Buffer | Promise<Buffer | undefined>, force: boolean): Promise<void> {
    await logFailure('Could not take a snapshot', async () => {
      const encrypted = await getEncrypted();
      if (encrypted) await this.options.snapshots.maybeTake(encrypted, { force });
    });
    await logFailure('Could not remove old snapshots', () => this.options.snapshots.prune());
  }

  private async readVault(): Promise<Buffer | undefined> {
    try {
      return await readFile(this.options.vaultPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  private startTimer(ms: number): void {
    this.timer = setTimeout(() => {
      this.clearTimer();
      // A failure has already gone to onError.
      this.flush().catch(() => {});
    }, ms);
    // Quitting flushes, so a timer need not keep the process alive.
    this.timer.unref();
  }

  private clearTimer(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.waitingToRetry = false;
  }
}

async function logFailure(message: string, step: () => unknown): Promise<void> {
  try {
    await step();
  } catch (error) {
    console.error(message, error);
  }
}
