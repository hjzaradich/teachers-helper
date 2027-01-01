import type { BrowserWindow } from 'electron';
import type { Paths } from '../paths';
import type { Printer } from '../printing/printer';
import type { SettingsStore } from '../settings';
import type { Backups } from '../vault/backup';
import type { Clock } from '../vault/snapshots';
import type { Vault } from '../vault/vault';

/** What a feature gets to work with. Each registers its own channels with `handle`. */
export interface FeatureContext {
  vault: Vault;
  settings: SettingsStore;
  /** The only place to get the time from, so that tests can set it. */
  clock: Clock;
  paths: Paths;
  printer: Printer;
  backups: Pick<Backups, 'status'>;
  /**
   * Calls `fn` after every unlock, and whenever the local date changes while unlocked. It runs before
   * any window hears of the unlock, and may write to the vault.
   */
  onDay(fn: (today: string) => void): void;
  mainWindow(): BrowserWindow | null;
  openMainWindow(): void;
}

/**
 * What the library does for other features. To be called only while unlocked. Each throws a PlainError that says what
 * is wrong, also when a file cannot be read yet because it is still in iCloud.
 */
export interface TeachingFiles {
  /**
   * The text as it was written. If it is longer than `max` characters, only its beginning, and `complete` is false.
   * Null only if no text can be read from the file, such as from a picture, or a PDF with a password.
   */
  textOf(materialId: string, max: number): Promise<{ text: string; complete: boolean } | null>;
  /** Where the file is, its name as she reads it, and its size now. */
  pathOf(materialId: string): Promise<{ path: string; name: string; bytes: number }>;
  /** Writes a file into the folder of a unit. Never replaces one: a name that is taken gets a number. */
  addFile(unitId: string, name: string, bytes: Uint8Array): Promise<{ path: string }>;
}
