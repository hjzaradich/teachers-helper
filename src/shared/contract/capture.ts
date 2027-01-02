// Quick capture. Every channel needs the vault unlocked, except capture:state and capture:close.
import type { CaptureReading } from '../capture/read';
import type { Tag } from '../people/types';

export interface CaptureInvoke {
  /** Also works while locked. `shortcutTaken`: another app has the saved shortcut. */
  'capture:state': [
    void,
    { locked: boolean; suggestDictation: boolean; shortcut: string; shortcutTaken: boolean },
  ];
  /** Also works while locked. */
  'capture:close': [void, void];
  'capture:read': [{ line: string }, CaptureReading<Tag>];
  'capture:save': [
    | { as: 'note' | 'contact'; studentId: string; tagId: string | null; text: string }
    /** The task is linked to the student, if there is one, and goes when they are deleted. */
    | { as: 'task'; studentId: string | null; text: string },
    /** `savedFor` names the student. '' : a task about nobody. */
    { undoId: string; savedFor: string },
  ];
  /** Once. It can be tried again after an unexpected failure, and not after a refusal. */
  'capture:undo': [{ undoId: string }, void];
  /** `ok` is false if another app has the shortcut. The old one then stays. */
  'capture:setShortcut': [{ shortcut: string }, { ok: boolean }];
}

export const CAPTURE_CHANNELS: Record<keyof CaptureInvoke, true> = {
  'capture:state': true,
  'capture:close': true,
  'capture:read': true,
  'capture:save': true,
  'capture:undo': true,
  'capture:setShortcut': true,
};
