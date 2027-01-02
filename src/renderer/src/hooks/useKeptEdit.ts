import { useCallback, useEffect, useRef, useState } from 'react';

// With the 200 ms until the data file is written, what she types is safe within a second.
const KEEP_EVERY_MS = 700;
// After a failure it waits twice as long each time, up to this, because every failure is logged.
const MAX_WAIT_MS = 10_000;

interface Options<Edit> {
  /** A new object whenever she has changed something, and only then. */
  edit: Edit;
  /** False if saving would change nothing. */
  changed: boolean;
  /** True if `edit` is at first one that was kept before. */
  wasKept: boolean;
  /** Sends what is waiting as soon as she leaves a field. */
  sendOnLeave?: boolean;
  /** This and `drop` must stay the same functions for as long as the editor is there. */
  keep(edit: Edit): Promise<unknown>;
  drop(): Promise<unknown>;
}

/**
 * Keeps what she types, so that a lock, a quit or a crash does not cost her the work.
 * The main process answers in the order it is asked. So nothing can bring an edit back after it
 * was saved or dropped, as long as nothing is sent after that: see `hold` and `leave`.
 */
export function useKeptEdit<Edit>({ edit, changed, wasKept, sendOnLeave = false, keep, drop }: Options<Edit>) {
  const [failing, setFailing] = useState(false);
  const newest = useRef({ edit, changed });
  const lastSent = useRef(wasKept ? edit : null);
  /** True if there may be something to drop. */
  const isKept = useRef(wasKept);
  const held = useRef(false);
  /** True once she has left. Nothing may be kept after that, whatever is still on its way. */
  const ended = useRef(false);
  const failures = useRef(0);
  const timer = useRef<number>(undefined);
  /** Sends what the timer is waiting to send. */
  const sendWaiting = useRef<() => void>(undefined);

  const stopTimer = useCallback(() => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
  }, []);

  const discard = useCallback(async () => {
    if (!isKept.current) return;
    isKept.current = false;
    lastSent.current = null;
    try {
      await drop();
    } catch (error) {
      isKept.current = true;
      throw error;
    }
  }, [drop]);

  const catchUp = useCallback(() => {
    const send = () => {
      timer.current = undefined;
      const sent = newest.current.edit;
      lastSent.current = sent;
      isKept.current = true;
      keep(sent).then(
        () => {
          failures.current = 0;
          setFailing(false);
        },
        () => {
          failures.current += 1;
          setFailing(true);
          if (lastSent.current === sent) lastSent.current = null;
          catchUp();
        },
      );
    };

    sendWaiting.current = send;
    if (held.current || ended.current) return;
    if (!newest.current.changed) {
      stopTimer();
      // If this fails, the edit is there the next time, and she can discard it then.
      discard().catch(() => {});
    } else if (newest.current.edit !== lastSent.current) {
      // One that is running goes on, so that typing without a pause cannot put it off.
      timer.current ??= window.setTimeout(send, Math.min(KEEP_EVERY_MS * 2 ** failures.current, MAX_WAIT_MS));
    }
  }, [keep, discard, stopTimer]);

  const end = useCallback(() => {
    ended.current = true;
    stopTimer();
  }, [stopTimer]);

  // A lock takes the editor away too. Set up before the effect below, because development runs both twice.
  useEffect(() => {
    ended.current = false;
    return end;
  }, [end]);

  // Leaving a field sends at once, so that pressing Lock right after typing loses nothing.
  useEffect(() => {
    if (!sendOnLeave) return;
    const sendNow = () => {
      if (timer.current === undefined) return;
      stopTimer();
      sendWaiting.current?.();
    };
    document.addEventListener('focusout', sendNow);
    return () => document.removeEventListener('focusout', sendNow);
  }, [sendOnLeave, stopTimer]);

  useEffect(() => {
    newest.current = { edit, changed };
    catchUp();
  }, [edit, changed, catchUp]);

  return {
    failing: failing && changed,
    /** Nothing is kept until `release`. To be called before she saves or discards. */
    hold: () => {
      held.current = true;
      stopTimer();
    },
    /** Goes on after a save or a discard that failed. */
    release: () => {
      held.current = false;
      catchUp();
    },
    drop: discard,
    /** Drops the edit for good. */
    leave: () => {
      end();
      discard().catch(() => {});
    },
    hasEnded: () => ended.current,
    /** Also within a step that began some changes ago. */
    newestEdit: () => newest.current.edit,
  };
}
