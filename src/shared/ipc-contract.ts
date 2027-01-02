import { CAPTURE_CHANNELS, type CaptureInvoke } from './contract/capture';
import { CLASS_VIEW_CHANNELS, type ClassViewInvoke } from './contract/class-view';
import { CONFERENCE_CHANNELS, type ConferenceInvoke } from './contract/conference';
import { GRADING_CHANNELS, type GradingInvoke } from './contract/grading';
import { HANDOFF_CHANNELS, type HandoffInvoke } from './contract/handoff';
import { LABS_CHANNELS, type LabsInvoke } from './contract/labs';
import { LIBRARY_CHANNELS, type LibraryInvoke } from './contract/library';
import { PEOPLE_CHANNELS, type PeopleInvoke } from './contract/people';
import { PLANS_CHANNELS, type PlansInvoke } from './contract/plans';
import { SAMPLES_CHANNELS, type SamplesInvoke } from './contract/samples';
import { TODAY_CHANNELS, type TodayInvoke } from './contract/today';
import type { BackupInfo, BackupStatus, Settings, Task, TaskLink, UnlockResult, VaultStatus } from './types';

/**
 * What a window can ask of the main process: channel → [request, response].
 * The channels of the features are in `contract/`.
 */
export interface IpcInvoke
  extends TodayInvoke,
    LibraryInvoke,
    LabsInvoke,
    PeopleInvoke,
    CaptureInvoke,
    ClassViewInvoke,
    GradingInvoke,
    SamplesInvoke,
    ConferenceInvoke,
    HandoffInvoke,
    PlansInvoke {
  'vault:status': [void, VaultStatus];
  /** Makes up a code. Nothing is stored until vault:create, vault:changeRecoveryCode or vault:renewKeys. */
  'vault:newRecoveryCode': [void, { recoveryCode: string }];
  'vault:create': [{ passcode: string; recoveryCode: string }, void];
  'vault:unlock': [{ passcode: string }, UnlockResult];
  'vault:unlockWithRecovery': [{ recoveryCode: string; newPasscode: string }, UnlockResult];
  'vault:lock': [void, void];
  /** `ok` is false if `current` is wrong. Only while unlocked. */
  'vault:changePasscode': [{ current: string; next: string }, { ok: boolean }];
  /** Only checks, before a new recovery code is shown. Only while unlocked. */
  'vault:checkPasscode': [{ passcode: string }, { ok: boolean }];
  /** `ok` is false if the passcode is wrong. Only while unlocked. */
  'vault:changeRecoveryCode': [{ passcode: string; recoveryCode: string }, { ok: boolean }];
  /**
   * New keys, for when someone may know the old passcode. `ok` is false if `current` is wrong. Only
   * while unlocked. `backupNote` says which older copies are still there, or that there is no new backup: the keys have changed then too.
   */
  'vault:renewKeys': [
    { current: string; next: string; recoveryCode: string; deleteOldBackups: boolean },
    { ok: boolean; backupNote?: string },
  ];
  'vault:recoverOptions': [void, { id: string; takenAt: string }[]];
  'vault:recoverFrom': [{ id: string; passcode: string }, UnlockResult];
  /** Without `dir`, the backup folder in the settings. */
  'backup:list': [{ dir?: string }, BackupInfo[]];
  'backup:runNow': [void, { ok: boolean; error?: string }];
  /** `passcode` can also be the recovery code: the data is then back, but still locked. */
  'backup:restore': [{ id: string; dir?: string; passcode: string }, UnlockResult];
  'backup:status': [void, BackupStatus];
  'settings:get': [void, Settings];
  /** Not the shortcut: capture:setShortcut tries it first. */
  'settings:update': [Partial<Omit<Settings, 'shortcut'>>, Settings];
  'dialog:pickFolder': [{ title: string; defaultPath?: string }, string | null];
  'print:window': [void, void];
  'app:version': [void, string];
  /** Only checks. Unlike vault:unlock it can never open the vault. */
  /**
   * Writes everything, unencrypted, into a new folder in `targetDir`. 'locked': a lock ended it, and the
   * folder is gone. 'left-behind': it was ended, and what was written could not be removed.
   */
  'export:all': [
    { passcode: string; targetDir: string },
    | { ok: true; path: string; fileCount: number }
    | { ok: false; reason: 'wrong-passcode' | 'write-failed' | 'locked' | 'left-behind' },
  ];
  /** Shows the newest export of this run in Finder. A window cannot say which folder. */
  'export:reveal': [void, void];
  'tasks:list': [void, Task[]];
  'tasks:add': [{ title: string; dueDate?: string | null; notes?: string; link?: Pick<TaskLink, 'kind' | 'id'> | null }, Task];
  /** A field that is left out stays as it is. null clears the due date or the link. */
  'tasks:update': [
    { id: string; title?: string; dueDate?: string | null; notes?: string; link?: Pick<TaskLink, 'kind' | 'id'> | null },
    void,
  ];
  'tasks:setStarred': [{ id: string; starred: boolean }, void];
  'tasks:setDone': [{ id: string; done: boolean }, void];
  'tasks:delete': [{ id: string }, void];
}

/** What the main process tells every window. */
export interface IpcEvents {
  'vault:state': VaultStatus;
  /** After vault:renewKeys has changed the keys, and before it goes on to the backups. */
  'vault:keysChanged': null;
  'data:changed': { tables: string[] };
  'save:error': { message: string };
  'save:ok': null;
  'backup:error': { message: string };
  /** After every backup, whether it worked or not. */
  'backup:changed': null;
  /** The timer that was to end at this moment, as `classView:timer` was given it, has ended. */
  'classView:timeUp': { endsAt: string };
}

// The preload refuses any channel not listed here. The types make a missing one a compile error.
export const INVOKE_CHANNELS: Record<keyof IpcInvoke, true> = {
  'vault:status': true,
  'vault:newRecoveryCode': true,
  'vault:create': true,
  'vault:unlock': true,
  'vault:unlockWithRecovery': true,
  'vault:lock': true,
  'vault:changePasscode': true,
  'vault:checkPasscode': true,
  'vault:changeRecoveryCode': true,
  'vault:renewKeys': true,
  'vault:recoverOptions': true,
  'vault:recoverFrom': true,
  'backup:list': true,
  'backup:runNow': true,
  'backup:restore': true,
  'backup:status': true,
  'settings:get': true,
  'settings:update': true,
  'dialog:pickFolder': true,
  'print:window': true,
  'app:version': true,
  'export:all': true,
  'export:reveal': true,
  'tasks:list': true,
  'tasks:add': true,
  'tasks:update': true,
  'tasks:setStarred': true,
  'tasks:setDone': true,
  'tasks:delete': true,
  ...TODAY_CHANNELS,
  ...LIBRARY_CHANNELS,
  ...LABS_CHANNELS,
  ...HANDOFF_CHANNELS,
  ...PLANS_CHANNELS,
  ...PEOPLE_CHANNELS,
  ...CAPTURE_CHANNELS,
  ...CLASS_VIEW_CHANNELS,
  ...GRADING_CHANNELS,
  ...SAMPLES_CHANNELS,
  ...CONFERENCE_CHANNELS,
};

export const EVENT_CHANNELS: Record<keyof IpcEvents, true> = {
  'vault:state': true,
  'vault:keysChanged': true,
  'data:changed': true,
  'save:error': true,
  'save:ok': true,
  'backup:error': true,
  'backup:changed': true,
  'classView:timeUp': true,
};

/** How an answer travels. An error is only a sentence for the person, never a stack trace. */
export type IpcReply<T> = { ok: true; value: T } | { ok: false; message: string };

/** window.th, made by the preload. */
export interface ThBridge {
  invoke<K extends keyof IpcInvoke>(channel: K, req: IpcInvoke[K][0]): Promise<IpcInvoke[K][1]>;
  /** Returns a function that stops listening. */
  on<K extends keyof IpcEvents>(channel: K, cb: (payload: IpcEvents[K]) => void): () => void;
  /** Where files that she chose or dropped are on the disk, in the same order. '' for one that is not on it. */
  pathsOf(files: File[]): string[];
}
