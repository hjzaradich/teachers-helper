// One way to save what is typed. No React here, so that it can be tested by itself: useAutoSave is
// what a screen calls.

/** How soon after typing it is saved. */
export const SAVE_MS = 800;

type Save = (text: string) => Promise<unknown>;

/**
 * `onError` is about what is on screen: why its newest save failed, and null once one works.
 * `onLost` is told why a save failed for a field that is gone, or that now stands for something else.
 * A `target` names what a text belongs to, such as a student's id.
 */
export function autoSaver(onError: (message: string | null) => void, onLost: (message: string) => void) {
  // The save goes with the text, so that it ends up where it was typed, whatever is on screen by then.
  let unsent: { text: string; save: Save; target: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** What the field stands for now. Null once it is gone. */
  let shown: string | null = '';
  /** The number of the newest save of each target. */
  const sends = new Map<string, number>();

  /** Sends what is not saved, at once. Saves arrive in the order they are sent. */
  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    const sent = unsent;
    if (!sent) return;
    unsent = null;
    const turn = (sends.get(sent.target) ?? 0) + 1;
    sends.set(sent.target, turn);
    const newest = () => sends.get(sent.target) === turn;
    sent.save(sent.text).then(
      () => {
        if (newest() && sent.target === shown) onError(null);
      },
      (thrown: unknown) => {
        if (!newest()) return;
        const message = thrown instanceof Error ? thrown.message : String(thrown);
        if (sent.target !== shown) return onLost(message);
        unsent ??= sent; // tried again at the next flush
        onError(message);
      },
    );
  }

  return {
    change(text: string, save: Save, target = ''): void {
      // One that waits for another target must not be dropped for this one.
      if (unsent && unsent.target !== target) flush();
      unsent = { text, save, target };
      // Not put off by the next letter, so that never more than this much typing is unsaved.
      timer ??= setTimeout(flush, SAVE_MS);
    },
    flush,
    /** The field is on screen, and stands for `target`. */
    enter(target: string): void {
      shown = target;
    },
    /** The field is going, or is about to stand for something else. */
    leave(): void {
      flush();
      shown = null;
    },
  };
}
