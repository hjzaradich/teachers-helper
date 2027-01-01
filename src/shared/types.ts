export type VaultState = 'none' | 'locked' | 'unlocked';

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: 'wrong-passcode' | 'corrupt' | 'newer-version' };
