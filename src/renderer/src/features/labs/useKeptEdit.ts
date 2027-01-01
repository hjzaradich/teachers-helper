import { useCallback, useEffect, useRef, useState } from 'react';
import type { LabEdit } from '../../../../shared/contract/labs';
import { invoke } from '../../api';

// With the 200 ms until the data file is written, what she types is safe within a second.
const KEEP_EVERY_MS = 700;

interface Options {
  /** Null for a new lab. */
  id: string | null;
  /** A new object whenever she has changed something, and only then. */
  edit: LabEdit;
  /** False if saving would change nothing. */
  changed: boolean;
  /** True if `edit` is at first one that was kept before. */
  wasKept: boolean;
}

/**
 * Keeps what she types, so that a lock, a quit or a crash does not cost her the work.
 * The main process answers in the order it is asked. So nothing can bring an edit back after it
 * was saved or dropped, as long as nothing is sent after that: see `hold`.
 */
export function useKeptEdit({ id, edit, changed, wasKept }: Options) {
  const [failing, setFailing] = useState(false);
  const newest = useRef({ edit, changed });
  const lastSent = useRef(wasKept ? edit : null);
  /** True if there may be something to drop. */
  const isKept = useRef(wasKept);
  const held = useRef(false);
  const timer = useRef<number>(undefined);

  const stopTimer = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const keep = useCallback(() => {
    timer.current = undefined;
    const sent = newest.current.edit;
    lastSent.current = sent;
    isKept.current = true;
    invoke('labs:keepEdit', { id, edit: sent }).then(
      () => setFailing(false),
      () => {
        if (lastSent.current === sent) lastSent.current = null;
        setFailing(true);
      },
    );
  }, [id]);

  const drop = useCallback(async () => {
    if (!isKept.current) return;
    isKept.current = false;
    lastSent.current = null;
    try {
      await invoke('labs:dropEdit', { id });
    } catch (error) {
      isKept.current = true;
      throw error;
    }
  }, [id]);

  const catchUp = useCallback(() => {
    if (held.current) return;
    if (!newest.current.changed) {
      stopTimer();
      // If this fails, the edit is there the next time, and she can discard it then.
      drop().catch(() => {});
    } else if (newest.current.edit !== lastSent.current) {
      // One that is running goes on, so that typing without a pause cannot put it off.
      timer.current ??= window.setTimeout(keep, KEEP_EVERY_MS);
    }
  }, [drop, keep, stopTimer]);

  // A lock takes the editor away. Nothing can be kept then, so a timer must not try.
  useEffect(() => stopTimer, [stopTimer]);

  useEffect(() => {
    newest.current = { edit, changed };
    catchUp();
  }, [edit, changed, catchUp]);

  /** Nothing is kept from here on. To be called before she saves, discards or leaves. */
  const hold = () => {
    held.current = true;
    stopTimer();
  };
  /** Goes on after a save or a discard that failed. */
  const release = () => {
    held.current = false;
    catchUp();
  };

  return { failing: failing && changed, hold, release, drop };
}
