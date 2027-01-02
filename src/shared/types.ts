export type VaultState = 'none' | 'locked' | 'unlocked';

/** 'keys-unusable': both copies of the file that holds the wrapped data key are missing or damaged. */
export type UnlockFailure = 'wrong-passcode' | 'corrupt' | 'keys-unusable' | 'newer-version';

export type UnlockResult =
  /**
   * After a restore, the attachment files that the backup lists and that did not come back:
   * `missingFiles` are not there or are damaged, `unansweredFiles` the folder did not give in time.
   */
  | { ok: true; missingFiles?: number; unansweredFiles?: number }
  | { ok: false; reason: UnlockFailure };

export interface VaultStatus {
  state: VaultState;
  /** True while open, if her recovery code may not work any more. */
  recoveryCodeBroken?: boolean;
  /**
   * True while locked after a change of her passcode or a restore was cut short. Which of two passcodes
   * opens the data is then known only once one of them has.
   */
  unfinishedChange?: boolean;
}

export type TaskSource = 'own' | 'lab-prep' | 'checklist';

/** The unit, lab or student a task is about, with its name as it is now. */
export type TaskLink = {
  kind: 'unit' | 'lab' | 'student';
  id: string;
  title: string;
  /** A made-up student. */
  practice?: true;
};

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
