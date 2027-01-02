// Quick capture: the channels of the small window.
import { z } from 'zod';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { dictationStaysOnMac } from '../../platform';
import { closeCaptureWindow } from '../../windows/capture-window';
import type { FeatureContext } from '../context';
import { dropSaved, findSaved, forgetSaved, readLine, saveCapture, undoCapture } from './capture';

const UNLOCKED = { requiresUnlocked: true };

// Far above what is allowed, which saving says in words.
const line = z.string().max(100_000);

/** Called once, at start-up. */
export function registerCapture({ vault, clock, settings }: FeatureContext): void {
  vault.on('state', (state) => {
    if (state === 'locked') forgetSaved();
  });

  handle('capture:state', z.void(), () => ({
    locked: vault.state() !== 'unlocked',
    suggestDictation: dictationStaysOnMac,
    shortcut: settings.get().shortcut,
  }));
  handle('capture:close', z.void(), () => closeCaptureWindow());
  handle('capture:read', z.strictObject({ line }), (req) => vault.read((db) => readLine(db, req.line)), UNLOCKED);
  handle(
    'capture:save',
    z.union([
      z.strictObject({
        as: z.enum(['note', 'contact']),
        studentId: z.string(),
        tagId: z.string().nullable(),
        text: line,
      }),
      z.strictObject({ as: z.literal('task'), studentId: z.string().nullable(), text: line }),
    ]),
    // What is saved as a note, a contact or a task is in the table of that name.
    (input) => vault.write((db) => saveCapture(db, input, clock.now()), [input.as]),
    UNLOCKED,
  );
  handle(
    'capture:undo',
    z.strictObject({ undoId: z.string() }),
    ({ undoId }) => {
      const saved = findSaved(undoId);
      try {
        vault.write((db) => undoCapture(db, saved), [saved.as]);
      } catch (error) {
        // After any other failure the screen says to try again.
        if (error instanceof PlainError) dropSaved(undoId);
        throw error;
      }
      dropSaved(undoId);
    },
    UNLOCKED,
  );
}
