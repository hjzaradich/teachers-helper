export type VaultState = 'none' | 'locked' | 'unlocked';

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: 'wrong-passcode' | 'corrupt' | 'newer-version' };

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
