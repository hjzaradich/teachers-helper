import { useCallback, useRef, useState } from 'react';
import { messageOf } from '../api';

/**
 * Runs what a button or form does. A step returns a sentence if it did not work, or throws.
 * While one is running, another click does nothing.
 */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const running = useRef(false);

  const run = useCallback(async (step: () => Promise<string | void>) => {
    if (running.current) return;
    running.current = true;
    setError(null); // so that the same error is announced again
    try {
      setError((await step()) ?? null);
    } catch (thrown) {
      setError(messageOf(thrown));
    } finally {
      running.current = false;
    }
  }, []);

  return { error, run };
}
