// Quick capture. Every channel needs the vault unlocked, except capture:state and capture:close.
import type { CaptureReading } from '../capture/read';
import type { Tag } from '../people/types';

export interface CaptureInvoke {
  /** Also works while locked. */
  'capture:state': [void, { locked: boolean; suggestDictation: boolean; shortcut: string }];
  /** Also works while locked. */
  'capture:close': [void, void];
  'capture:read': [{ line: string }, CaptureReading<Tag>];
  'capture:save': [
    | { as: 'note' | 'contact'; studentId: string; tagId: string | null; text: string }
    | { as: 'task'; text: string },
    { undoId: string; savedFor: string },
  ];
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
