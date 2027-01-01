import { useEffect, useRef, useState } from 'react';
import type { Plan } from '../../../../shared/contract/plans';
import { invoke } from '../../api';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useUnits } from '../../hooks/useUnits';

export type PlanChannels = 'outlines' | 'questions';

/** What she can change of a saved outline or question set. It is saved as one text. */
interface PlanEdit {
  unitId: string | null;
  content: unknown;
}

/** Saves an outline or a question set while she edits it. For a component that has the id of the plan as its key. */
export function useSavedPlan(channels: PlanChannels, plan: Plan<unknown>) {
  const { id } = plan;
  const [missing, setMissing] = useState<string | null>(null);
  const newestSave = useRef<Promise<unknown>>(Promise.resolve());

  const save = (text: string) => {
    const { unitId, content } = JSON.parse(text) as PlanEdit;
    const saving = invoke(`${channels}:save`, { id, unitId, content }).then((saved) => setMissing(saved.missing));
    newestSave.current = saving;
    return saving;
  };

  const first: PlanEdit = { unitId: plan.unitId, content: plan.unfinished ?? plan.content };
  const { text, setText, error } = useAutoSave({ value: JSON.stringify(first), save, target: id });
  const edit = JSON.parse(text) as PlanEdit;
  // A unit can go while she is on the page. Until the units are listed, the saved one counts.
  const units = useUnits();
  const unitIsGone = units?.every((unit) => unit.id !== edit.unitId) ?? false;

  // Only a save says what is missing, so an edit from before is saved once more as it is.
  const unfinished = useRef(plan.unfinished === null ? null : text);
  useEffect(() => {
    if (unfinished.current !== null) save(unfinished.current).catch(() => {});
    unfinished.current = null;
  });

  return {
    content: edit.content,
    unitId: unitIsGone ? null : edit.unitId,
    units,
    change: (patch: Partial<PlanEdit>) => setText(JSON.stringify({ ...edit, ...patch })),
    /** What keeps the newest edit from being the whole version, in a sentence. */
    missing,
    /** Why the newest edit could not be saved. */
    error,
    /**
     * Resolves once everything she has typed is saved, and rejects if that fails. Leaving a field saves it, but a
     * button can also be pressed without that, such as by a screen reader. The saver listens for this event.
     */
    settled: async () => {
      document.dispatchEvent(new FocusEvent('focusout'));
      await newestSave.current;
    },
  };
}
