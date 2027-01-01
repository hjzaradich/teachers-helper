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
