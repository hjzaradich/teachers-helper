import { useRef, useState } from 'react';
import type { PeopleInvoke } from '../../../../shared/contract/people';
import type { RosterForm } from '../../../../shared/people/roster';
import { invoke } from '../../api';
import { useQuery } from '../../hooks/useQuery';

const NOT_KEPT = 'What you type is not being kept at the moment. Save it so that you do not lose it.';

/**
 * What she types about names to add, kept as she types it, so that a lock does not cost her the work.
 * `classId` is null for a new class. Each change is sent at once: the main process answers in the order
 * it is asked, so nothing can bring a draft back after it was dropped.
 */
export function useRosterDraft(classId: string | null) {
  const query = useQuery('classes:getDraft', { classId }, []);
  const [failing, setFailing] = useState(false);
  // While it is being saved, so that what is typed meanwhile does not bring the draft back.
  const held = useRef(false);

  const send = (draft: PeopleInvoke['classes:setDraft'][0]['draft']) => invoke('classes:setDraft', { classId, draft });
  const keep = (name: string, form: RosterForm) => {
    if (held.current) return;
    send(name || form.pasted ? { name, form } : null).then(
      () => setFailing(false),
      () => setFailing(true),
    );
  };

  return {
    /** Null if there is none, and undefined until that is known. */
    draft: query.error ? null : query.data,
    error: failing ? NOT_KEPT : query.error,
    keep,
    hold: () => {
      held.current = true;
    },
    release: (name: string, form: RosterForm) => {
      held.current = false;
      keep(name, form);
    },
    discard: () => {
      held.current = true;
      return send(null).catch((thrown: unknown) => {
        held.current = false; // the form stays, and what is typed in it is kept again
        throw thrown;
      });
    },
  };
}

export type RosterDraft = ReturnType<typeof useRosterDraft>;
