import { globalShortcut, type BrowserWindow } from 'electron';
import { DEFAULT_SHORTCUT, whyNot } from '../../../shared/capture/shortcut';
import { PlainError } from '../../plain-error';
import type { SettingsStore } from '../../settings';

interface CaptureShortcutOptions {
  settings: SettingsStore;
  press(): void;
}

/** The shortcut that works in every app. */
export class CaptureShortcut {
  /** The one she has chosen. */
  private chosen = DEFAULT_SHORTCUT;
  /** The one this app has now. Null if another app has it, while she records a new one, and at the end. */
  private held: string | null = null;
  private taken = false;
  private stopped = false;
  private leaveWindow = () => {};
  private tellChange = () => {};

  constructor(private readonly options: CaptureShortcutOptions) {}

  /** To be called once the app is ready. */
  start(): void {
    const { shortcut } = this.options.settings.get();
    // The settings can be written without the check in `change`. A plain N would be gone from every app.
    if (whyNot(shortcut) === null) this.chosen = shortcut;
    this.hold();
  }

  /** For good. */
  stop(): void {
    this.stopped = true;
    this.letGo();
    this.leaveWindow();
  }

  state(): { shortcut: string; shortcutTaken: boolean } {
    return { shortcut: this.chosen, shortcutTaken: this.taken };
  }

  /** Calls `fn` when what `state` says may have changed. */
  onChange(fn: () => void): void {
    this.tellChange = fn;
  }

  /** False if another app has it. Then, and after an error, the old one stays. */
  change(next: string): boolean {
    try {
      const refused = whyNot(next);
      if (refused !== null) throw new PlainError(refused);
      if (next === this.chosen) {
        this.resume();
        return !this.taken;
      }
      if (!this.register(next)) return false;
      try {
        this.options.settings.update({ shortcut: next });
      } catch (error) {
        globalShortcut.unregister(next);
        console.error('The shortcut could not be saved', (error as NodeJS.ErrnoException).code);
        throw new PlainError('Your settings could not be saved. Try again.');
      }
      this.letGo();
      this.chosen = this.held = next;
      this.taken = false;
      this.tellChange();
      return true;
    } finally {
      this.resume();
    }
  }

  /** Lets go of the shortcut while she records one in `win`, or its keys would never get there. */
  pause(win: BrowserWindow | null): void {
    this.leaveWindow();
    this.letGo();
    const resume = () => this.resume();
    win?.once('blur', resume);
    this.leaveWindow = () => {
      win?.off('blur', resume);
      this.leaveWindow = () => {};
    };
  }

  /** Takes it back, if it is not held. */
  resume(): void {
    this.leaveWindow();
    if (this.held === null) this.hold();
  }

  private hold(): void {
    if (this.stopped) return;
    if (this.register(this.chosen)) this.held = this.chosen;
    this.taken = this.held === null;
    this.tellChange();
  }

  private letGo(): void {
    if (this.held !== null) globalShortcut.unregister(this.held);
    this.held = null;
  }

  private register(shortcut: string): boolean {
    try {
      return globalShortcut.register(shortcut, this.options.press);
    } catch {
      return false;
    }
  }
}
