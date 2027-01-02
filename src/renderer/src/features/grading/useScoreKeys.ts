// The keys of the scoring screens. They are for when she is not typing.
import { useEffect, useRef } from 'react';

const TYPING = 'input, textarea, select, [contenteditable="true"], form, [data-own-keys]';
/** Where Enter and Space press what has focus. */
const PRESSABLE = 'button, a, summary';

function isForTheScreen(event: KeyboardEvent): boolean {
  if (event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey) return false;
  const target = event.target as Element;
  if (target.closest(TYPING)) return false;
  // The search box, and any question.
  if (document.querySelector('dialog[open], [role="alertdialog"]')) return false;
  return !((event.key === 'Enter' || event.key === ' ') && target.closest(PRESSABLE));
}

/** `onKey` returns true if the key meant something. */
export function useScoreKeys(onKey: (event: KeyboardEvent) => boolean): void {
  const newest = useRef(onKey);
  useEffect(() => {
    newest.current = onKey;
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (isForTheScreen(event) && newest.current(event)) event.preventDefault();
    };
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);
}
