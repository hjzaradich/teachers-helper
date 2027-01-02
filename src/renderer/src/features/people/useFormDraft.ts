import { useState } from 'react';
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
  const send = (fields: Fields | null) => invoke('people:setDraft', { form, studentId, fields });

  return {
    error: failing ? NOT_KEPT : null,
    /** A form with nothing in it, which is `null`, keeps nothing. */
    keep: (fields: Fields | null) =>
      void send(fields).then(
        () => setFailing(false),
        () => setFailing(true),
      ),
    drop: () => send(null),
  };
}
