// One way to save what is typed. No React here, so that it can be tested by itself: useAutoSave is
// what a screen calls.

/** How soon after typing it is saved. */
export const SAVE_MS = 800;

type Save = (text: string) => Promise<unknown>;

/** `onError` is told why the newest save failed, and null once one works. */
export function autoSaver(onError: (message: string | null) => void) {
  // The save goes with the text, so that it ends up where it was typed, whatever is on screen by then.
  let unsent: { text: string; save: Save } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sends = 0;

  /** Sends what is not saved, at once. Saves arrive in the order they are sent. */
  function flush(): void {
    clearTimeout(timer);
    timer = undefined;
    const sent = unsent;
    if (!sent) return;
    unsent = null;
    const turn = ++sends;
    sent.save(sent.text).then(
      () => {
        if (turn === sends) onError(null);
      },
      (thrown: unknown) => {
        if (turn !== sends) return;
        unsent ??= sent; // tried again at the next flush
        onError(thrown instanceof Error ? thrown.message : String(thrown));
      },
    );
  }

  return {
    change(text: string, save: Save): void {
      unsent = { text, save };
      // Not put off by the next letter, so that never more than this much typing is unsaved.
      timer ??= setTimeout(flush, SAVE_MS);
    },
    flush,
  };
}
