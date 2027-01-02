import { useRef, useState } from 'react';
import type { DraftForm } from '../../../../shared/contract/people';
import { invoke } from '../../api';

const NOT_KEPT = 'What you type is not being kept at the moment. Save it so that you do not lose it.';

export type Fields = Record<string, string>;

/**
 * Keeps what she types in a short form, so that a lock does not cost her the work. Each change is sent
 * at once: the main process answers in the order it is asked, so nothing can bring a draft back after
 * it was dropped. Read what was kept with 'people:getDraft'.
 */
export function useFormDraft(form: DraftForm, studentId: string | null) {
  const [failing, setFailing] = useState(false);
  // While the draft is being dropped, so that what is typed meanwhile does not bring it back.
  const held = useRef(false);
  const send = (fields: Fields | null) => invoke('people:setDraft', { form, studentId, fields });

  return {
    error: failing ? NOT_KEPT : null,
    /** A form with nothing in it, which is `null`, keeps nothing. */
    keep: (fields: Fields | null) => {
      if (held.current) return;
      send(fields).then(
        () => setFailing(false),
        () => setFailing(true),
      );
    },
    drop: () => {
      held.current = true;
      return send(null).catch((thrown: unknown) => {
        held.current = false; // the form stays, and what is typed in it is kept again
        throw thrown;
      });
    },
    /** For a form that stays on the page once its draft is dropped. */
    resume: () => {
      held.current = false;
    },
  };
}
