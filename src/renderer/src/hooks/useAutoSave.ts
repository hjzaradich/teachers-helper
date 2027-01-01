import { useEffect, useState } from 'react';
import { autoSaver } from './auto-save';

/**
 * Saves a field while she types: 800 ms after the first unsaved letter, when she leaves the field and
 * when it goes off the page. `value` is what is stored, and `text` what to show in the field. Once she
 * has typed, a new `value` no longer goes into it, so give the field's component a `key` if it can
 * come to stand for something else. Nothing is kept in the window after a lock.
 */
export function useAutoSave({ value, save }: { value: string; save(text: string): Promise<unknown> }) {
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saver] = useState(() => autoSaver(setError));

  useEffect(() => {
    // Any field that is left. Only the one she was typing in has something to send.
    document.addEventListener('focusout', saver.flush);
    return () => {
      document.removeEventListener('focusout', saver.flush);
      saver.flush();
    };
  }, [saver]);

  const setText = (text: string) => {
    setTyped(text);
    saver.change(text, save);
  };

  return { text: typed ?? value, setText, error };
}
