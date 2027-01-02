// Quick capture: the channels of the small window.
import { BrowserWindow, type WebContents } from 'electron';
import { z } from 'zod';
import { RECORDING } from '../../../shared/capture/shortcut';
import { handle } from '../../ipc/register';
import { PlainError } from '../../plain-error';
import { dictationStaysOnMac } from '../../platform';
import type { FeatureContext } from '../context';
import { dropSaved, findSaved, forgetSaved, readLine, saveCapture, undoCapture } from './capture';
import type { CaptureShortcut } from './shortcut';

const UNLOCKED = { requiresUnlocked: true };

// Far above what is allowed, which saving says in words.
const line = z.string().max(100_000);

interface CaptureParts {
  shortcut: CaptureShortcut;
  /** Hides the small window. */
  hide(): void;
  /** Makes the small window as high as its page says. */
  fit(page: WebContents, height: number): void;
}

/** Called once, at start-up. */
export function registerCapture({ vault, clock }: FeatureContext, { shortcut, hide, fit }: CaptureParts): void {
  vault.on('state', (state) => {
    if (state !== 'locked') return;
    forgetSaved();
    shortcut.resume(); // the screen that records one is gone
  });

  handle('capture:state', z.void(), () => ({
    locked: vault.state() !== 'unlocked',
    suggestDictation: dictationStaysOnMac,
    ...shortcut.state(),
  }));
  handle('capture:close', z.void(), () => hide());
  handle('capture:fit', z.strictObject({ height: z.number() }), ({ height }, event) => fit(event.sender, height));
  handle(
    'capture:setShortcut',
    z.strictObject({ shortcut: z.string().max(100) }),
    (req, event) => {
      if (req.shortcut !== RECORDING) return { ok: shortcut.change(req.shortcut) };
      shortcut.pause(BrowserWindow.fromWebContents(event.sender));
      return { ok: true };
    },
    UNLOCKED,
  );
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
