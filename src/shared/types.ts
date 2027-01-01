export type VaultState = 'none' | 'locked' | 'unlocked';

/** 'keys-unusable': both copies of the file that holds the wrapped data key are missing or damaged. */
export type UnlockFailure = 'wrong-passcode' | 'corrupt' | 'keys-unusable' | 'newer-version';

export type UnlockResult =
  | { ok: true }
  | { ok: false; reason: UnlockFailure };

export interface VaultStatus {
  state: VaultState;
  /** True at an unlock that found that her recovery code does not work any more. */
  recoveryCodeBroken?: boolean;
}

export type TaskSource = 'own' | 'lab-prep' | 'checklist';

/** The unit or lab a task is about, with its name as it is now. */
export type TaskLink = { kind: 'unit' | 'lab'; id: string; title: string };

export interface Task {
  id: string;
  title: string;
  /** YYYY-MM-DD: a day, without a time. */
  dueDate: string | null;
  done: boolean;
  /** Null while it is open, and for one that was finished before the app kept this. */
  doneAt: string | null;
  createdAt: string;
  notes: string;
  /** One of the few picked out to do first. A finished task has no star. */
  starred: boolean;
  source: TaskSource;
  link: TaskLink | null;
}

/** The four steps of the safety check that a lab needs before its handout prints. */
export type SafetyStep = 'sds' | 'risks' | 'actions' | 'trial-run';

export interface Settings {
  libraryDir: string;
  backupDir: string;
  handoffDir: string;
  autoLockMinutes: number;
  shortcut: string;
  /** When to remind her of what is due, as 'HH:MM' on a 24-hour clock. Null is off. */
  reminderTime: string | null;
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
