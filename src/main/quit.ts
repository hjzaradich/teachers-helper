import { atMost } from './at-most';
import type { SaveStatus } from './save-status';
import type { Backups } from './vault/backup';
import type { Vault } from './vault/vault';

const NOT_LOCKED = 'It did not lock, so your data is still open.';
const NOT_CLOSED = 'It did not close, so that nothing is lost.';

// A quit that takes longer than this goes on with the window hidden.
const HIDE_AFTER_MS = 500;

interface SafeQuitOptions {
  vault: Pick<Vault, 'lock' | 'state'>;
  backups: Pick<Backups, 'replaced' | 'abandonRestore' | 'leftReading'>;
  saveStatus: Pick<SaveStatus, 'lockRefused'>;
  /** Ends what is running, then backs up what has changed. */
  finishBackups(): Promise<void>;
  /** How long the lock and the backups together can hold up a quit. */
  limitMs(): number;
  /** Brings the window forward when a quit is called off. */
  open(): void;
  hideWindow(): void;
  /** Asks the app to quit, which comes back to `beforeQuit`. */
  quit(): void;
  /** Makes sure that the process ends with the app, whatever is still running in it. */
  killAtQuit(): void;
}

/** Holds every quit back until the data is saved, locked and backed up, then quits for real. */
export class SafeQuit {
  private quitting = false;
  private ready = false;

  constructor(private readonly options: SafeQuitOptions) {}

  /** True from the first request to quit, unless the quit has to be called off. */
  isQuitting(): boolean {
    return this.quitting;
  }

  /** True once the data is saved and locked for a quit. Until then, closing the window only hides it. */
  isReady(): boolean {
    return this.ready;
  }

  /** Every lock goes through here. False if something could not be saved: the vault then stays unlocked. */
  async lockVault(): Promise<boolean> {
    try {
      await this.options.vault.lock();
      return true;
    } catch (error) {
      console.error('Not locked, because the data could not be saved', error);
      this.options.saveStatus.lockRefused(error, this.quitting ? NOT_CLOSED : NOT_LOCKED);
      return false;
    }
  }

  /** To be called at every request to quit, also the one made here at the end. */
  beforeQuit(event: { preventDefault(): void }): void {
    if (this.ready) return;
    event.preventDefault();
    if (this.quitting) return;
    this.quitting = true;
    void this.lockAndBackUp();
  }

  private async lockAndBackUp(): Promise<void> {
    const { vault, backups, finishBackups, limitMs, open, hideWindow, quit, killAtQuit } = this.options;
    const limit = limitMs();
    const deadline = Date.now() + limit;
    // One that is still reading from the backup folder has changed nothing, and must not start to now.
    backups.abandonRestore();
    const locking = this.lockVault();
    // A lock can wait behind a restore that hangs. The vault is locked then, so there is nothing to save.
    const answered = await atMost(limit, locking);
    if ((answered || vault.state() === 'unlocked') && !(await locking)) {
      this.quitting = false;
      open();
      return;
    }
    // The page still shows what was open before the lock, so it may not stay long.
    const hide = setTimeout(hideWindow, HIDE_AFTER_MS);
    const finished = await atMost(Math.max(0, deadline - Date.now()), finishBackups()).catch((error) => {
      console.error('The last backup failed', error);
      return true;
    });
    clearTimeout(hide);
    if (!finished) {
      console.error('The backup folder does not answer. Quitting without the last backup.');
      // Files that are being put in place are never left half done. That needs no backup folder:
      // a restore has everything on this computer before it starts on them.
      await backups.replaced();
    }
    // A file operation that hangs would also keep the process from ending by itself.
    if (!finished || backups.leftReading()) killAtQuit();
    this.ready = true;
    quit();
  }
}
