export type VaultState = 'none' | 'locked' | 'unlocked';

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: 'wrong-passcode' | 'corrupt' | 'newer-version' };

export interface VaultStatus {
  state: VaultState;
}

export interface Settings {
  libraryDir: string;
  backupDir: string;
  handoffDir: string;
  autoLockMinutes: number;
  shortcut: string;
  windowBounds: { x: number; y: number; width: number; height: number } | null;
}
