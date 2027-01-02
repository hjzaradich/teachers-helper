import type { BrowserWindow } from 'electron';
import type { Paths } from '../paths';
import type { Printer } from '../printing/printer';
import type { SettingsStore } from '../settings';
import type { Backups } from '../vault/backup';
import type { Clock } from '../vault/snapshots';
import type { Vault } from '../vault/vault';

/**
 * The encrypted files of work samples, outside the database. A sample is opened only with the key in
 * its row. A file is written before its row, and a row goes before its file.
 */
export interface AttachmentStore {
  write(id: string, part: 'file' | 'thumb', key: Uint8Array, bytes: Uint8Array): Promise<void>;
  /** Null if it is not there. */
  read(id: string, part: 'file' | 'thumb', key: Uint8Array): Promise<Buffer | null>;
  remove(ids: string[]): Promise<void>;
}

/** What a feature gets to work with. Each registers its own channels with `handle`. */
export interface FeatureContext {
  vault: Vault;
  settings: SettingsStore;
  /** The only place to get the time from, so that tests can set it. */
  clock: Clock;
  paths: Paths;
  printer: Printer;
  backups: Pick<Backups, 'status' | 'run' | 'list' | 'removeAll' | 'whileKeeping'>;
  /** Keeps a quit waiting until the work has ended, as long as a quit can be held. */
  holdQuit<T>(work: Promise<T>): Promise<T>;
  /**
   * Calls `fn` after every unlock, and whenever the local date changes while unlocked. It runs before
   * any window hears of the unlock, and may write to the vault.
   */
  onDay(fn: (today: string) => void): void;
  mainWindow(): BrowserWindow | null;
  openMainWindow(): void;
  attachments: AttachmentStore;
  /** What the projector may show. Kept in the main process, so that no window can forget it. */
  classView: { isOn(): boolean; set(on: boolean): void; onChange(fn: (on: boolean) => void): void };
  /** An idle lock waits while `fn` says true. Sleep, screen lock and Lock do not wait. */
  holdLock(fn: () => boolean): void;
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
