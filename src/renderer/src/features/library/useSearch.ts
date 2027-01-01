import { useEffect, useRef, useState } from 'react';
import type { SearchAnswer } from '../../../../shared/contract/library';
import { invoke, messageOf, on } from '../../api';
import { LIBRARY_CHANGES } from './useLibrary';

export type Found = SearchAnswer & { query: string };

/** How long after the last key. */
const WAIT_MS = 150;
/** As long as more may turn up. */
const AGAIN_MS = 2000;
/** After this many failures in a row it waits until she types or the library changes. */
const MOST_FAILURES = 4;

// For as long as the vault is open, so that the text is still there after a look at a unit.
let lastText = '';
on('vault:state', ({ state }) => {
  if (state !== 'unlocked') lastText = '';
});

/** The text in the field, which outlives the page. */
export function useSearchText() {
  const [text, setText] = useState(lastText);
  const change = (next: string) => {
    lastText = next;
    setText(next);
  };
  return [text, change] as const;
}

/**
 * What is found for the text in the field. The last answer stays until there is one for a new text, so look at its
 * `query`. Asks again when the library changes, and now and then as long as more may turn up.
 */
export function useSearch(text: string): { found: Found | null; error: string | null } {
  const query = text.trim();
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<string | null>(null);
  const typed = useRef(false); // not yet, if the text was there when the page opened

  useEffect(() => {
    const wait = typed.current ? WAIT_MS : 0;
    typed.current = true;
    setError(null);
    if (query === '') {
      setFound(null);
      return;
    }
    let stopped = false;
    let newest = 0;
    let expectsMore = true;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const ask = async () => {
      timer = undefined;
      const turn = ++newest;
      const isNews = () => !stopped && turn === newest;
      try {
        const answer = await invoke('library:search', { text: query });
        if (!isNews()) return;
        setFound((before) => (before?.query === query ? update(before, answer) : { ...answer, query }));
        setError(null);
        failures = 0;
        // Not for `looking`: the end of that is announced, and with a disk that hangs there is none.
        expectsMore = answer.incomplete || answer.stillReading > 0;
      } catch (thrown) {
        if (!isNews()) return;
        // What was found for another text would pass for an answer to this one.
        setFound((before) => (before?.query === query ? before : null));
        setError(messageOf(thrown));
        if (++failures >= MOST_FAILURES) return;
      }
      // Something that changed meanwhile has it ask sooner.
      if (expectsMore && timer === undefined) askIn(AGAIN_MS);
    };
    const askIn = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void ask(), ms);
    };

    askIn(wait);
    const stopListening = on('data:changed', ({ tables }) => {
      if (tables.some((table) => LIBRARY_CHANGES.includes(table))) {
        failures = 0;
        askIn(WAIT_MS);
      }
    });
    return () => {
      stopped = true;
      clearTimeout(timer);
      stopListening();
    };
  }, [query]);

  return query === '' ? { found: null, error: null } : { found, error };
}

/** What to show after another answer for the same text. One that is incomplete takes nothing away. */
function update(before: Found, answer: SearchAnswer): Found {
  if (!answer.incomplete) return { ...answer, query: before.query };
  const known = new Set(before.hits.map(({ materialId }) => materialId));
  return {
    ...answer,
    query: before.query,
    hits: [...before.hits, ...answer.hits.filter(({ materialId }) => !known.has(materialId))],
    more: before.more || answer.more,
    incomplete: before.incomplete,
  };
}
