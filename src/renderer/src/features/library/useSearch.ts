import { useEffect, useState } from 'react';
import type { LibraryInvoke } from '../../../../shared/contract/library';
import { invoke, messageOf, on } from '../../api';
import { LIBRARY_CHANGES } from './useLibrary';

type Found = LibraryInvoke['library:search'][1] & { query: string };

/** How long after the last key. */
const WAIT_MS = 150;
/** While files are still being read. */
const AGAIN_MS = 2000;

/**
 * What is found for the text in the field. The last answer stays until there is one for a new text, so look at its
 * `query`. Asks again when the library changes, and now and then while files are still being read.
 */
export function useSearch(text: string): { found: Found | null; error: string | null } {
  const query = text.trim();
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    if (query === '') {
      setFound(null);
      return;
    }
    let stopped = false;
    let newest = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = async () => {
      timer = undefined;
      const turn = ++newest;
      const isNews = () => !stopped && turn === newest;
      try {
        const answer = await invoke('library:search', { text: query });
        if (!isNews()) return;
        setFound({ ...answer, query });
        setError(null);
        // Something that changed meanwhile has it ask sooner.
        if (answer.stillReading > 0 && timer === undefined) askIn(AGAIN_MS);
      } catch (thrown) {
        if (isNews()) setError(messageOf(thrown));
      }
    };
    const askIn = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void ask(), ms);
    };

    askIn(WAIT_MS);
    const stopListening = on('data:changed', ({ tables }) => {
      if (tables.some((table) => LIBRARY_CHANGES.includes(table))) askIn(WAIT_MS);
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stopListening();
    };
  }, [query]);

  return query === '' ? { found: null, error: null } : { found, error };
}
