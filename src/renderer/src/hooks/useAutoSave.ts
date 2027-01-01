import { useEffect, useState } from 'react';
import { showBanner } from '../components/Banners';
import { autoSaver } from './auto-save';

/** No field is left to say it, so the top of the screen does. */
const tellLost = (message: string) => showBanner('autosave', `What you typed last was not saved. ${message}`);

/**
 * Saves a field while she types: 800 ms after the first unsaved letter, when she leaves the field and
 * when it goes off the page. `value` is what is stored, and `text` what to show in the field. Once she
 * has typed, a new `value` no longer goes into it. Nothing is kept in the window after a lock.
 *
 * If the field can come to stand for something else while it stays on the page, such as another
 * student, pass `target`, which names it (the student's id). What is unsaved then still goes to the
 * old one, and the field shows the `value` of the new one. `save` may be a new function at every render.
 */
export function useAutoSave({
  value,
  save,
  target = '',
}: {
  value: string;
  save(text: string): Promise<unknown>;
  target?: string;
}) {
  const [typed, setTyped] = useState<{ target: string; text: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saver] = useState(() => autoSaver(setError, tellLost));

  // What was typed and what went wrong belong to the target that is gone. Set while rendering, so
  // that they are never shown for the new one.
  const [shown, setShown] = useState(target);
  if (shown !== target) {
    setShown(target);
    setTyped(null);
    setError(null);
  }

  useEffect(() => {
    saver.enter(target);
    // Any field that is left. Only the one she was typing in has something to send.
    document.addEventListener('focusout', saver.flush);
    return () => {
      document.removeEventListener('focusout', saver.flush);
      saver.leave();
    };
  }, [saver, target]);

  const setText = (text: string) => {
    setTyped({ target, text });
    saver.change(text, save, target);
  };

  return { text: typed?.target === target ? typed.text : value, setText, error };
}
