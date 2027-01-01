export type VaultState = 'none' | 'locked' | 'unlocked';

/** 'keys-unusable': both copies of the file that holds the wrapped data key are missing or damaged. */
export type UnlockFailure = 'wrong-passcode' | 'corrupt' | 'keys-unusable' | 'newer-version';

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: UnlockFailure };

export interface VaultStatus {
  state: VaultState;
}

export interface Task {
  id: string;
  title: string;
  /** YYYY-MM-DD: a day, without a time. */
  dueDate: string | null;
  done: boolean;
  createdAt: string;
}

export interface Settings {
  libraryDir: string;
  backupDir: string;
  handoffDir: string;
  autoLockMinutes: number;
  shortcut: string;
  windowBounds: { x: number; y: number; width: number; height: number } | null;
}

/** One dated copy of the data in the backup folder. */
export interface BackupInfo {
  /** The name of its folder. */
  id: string;
  createdAt: string;
  appVersion: string;
  bytes: number;
}

export interface BackupStatus {
  lastOkAt: string | null;
  /** Why the last backup failed, until one works. */
  lastError: string | null;
}
