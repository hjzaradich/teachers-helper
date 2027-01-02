import { autoSaver } from '../../../hooks/auto-save';
import type { DraftEdit } from '../DraftViews';

/**
 * Saves a draft while she changes it, in the way of `autoSaver`, and lets a step such as approving wait until
 * the draft is saved as it is on screen. No React here, so that it can be tested by itself.
 */
export function draftSaver(
  id: string,
  save: (edit: DraftEdit) => Promise<unknown>,
  onError: (message: string | null) => void,
  onLost: (message: string) => void,
) {
  const saver = autoSaver(onError, onLost);
  // Changes are counted. All is saved once the last one is.
  let changed = 0;
  let saved = 0;
  let newest: Promise<unknown> = Promise.resolve();
  const isSettled = () => saved === changed;

  return {
    change(edit: DraftEdit): void {
      const turn = ++changed;
      const send = (text: string) => {
        newest = save(JSON.parse(text) as DraftEdit).then(() => {
          saved = Math.max(saved, turn);
        });
        return newest;
      };
      saver.change(JSON.stringify(edit), send, id);
    },
    flush: saver.flush,
    enter: () => saver.enter(id),
    leave: saver.leave,
    isSettled,
    /** Resolves once everything is saved, also what is typed meanwhile. Throws if the newest save fails. */
    async settle(): Promise<void> {
      while (!isSettled()) {
        saver.flush();
        await newest;
      }
    },
  };
}
