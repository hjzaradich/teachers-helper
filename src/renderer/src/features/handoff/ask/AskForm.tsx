import { useEffect, useRef, type ReactNode } from 'react';
import { ErrorText } from '../../../components/ErrorText';
import { SelectField } from '../../labs/fields';
import { AskField, AskProblem } from './fields';
import type { Limit } from './limits';
import type { AskUnit, useAskForm, UnitTyped } from './useAskForm';

/** What is around the fields of every form. `AskScreen` has the title and what she must not type. */
export function AskForm({
  form: { problem, error, submit, cancel, changing },
  children,
}: {
  form: Omit<ReturnType<typeof useAskForm>, 'typed' | 'set' | 'showProblem'>;
  children: ReactNode;
}) {
  const fields = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (problem) fields.current?.querySelector<HTMLElement>(`[data-field="${problem.field}"]`)?.focus();
  }, [problem]);

  return (
    <AskProblem value={problem}>
      <form
        className="ask-form"
        ref={fields}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        {children}
        <ErrorText text={error} />
        <div className="actions">
          {changing && (
            <button type="button" onClick={cancel}>
              Cancel
            </button>
          )}
          <button type="submit" className="primary">
            {changing ? 'Save the change' : 'Add to the outbox'}
          </button>
        </div>
      </form>
    </AskProblem>
  );
}

interface UnitFieldsProps {
  typed: UnitTyped;
  units: AskUnit[] | undefined;
  limit: Limit;
  set(patch: UnitTyped): void;
}

/** The unit that the draft goes into, and its name as Claude gets it. */
export function UnitFields({ typed, units, limit, set }: UnitFieldsProps) {
  const unitId = unitStillThere(typed.unitId, units);
  const choose = (id: string) => {
    const nameOf = (one: string | null) => units?.find((unit) => unit.id === one)?.name;
    // A name that she wrote herself stays.
    const isHers = typed.unit.trim() !== '' && typed.unit !== nameOf(unitId);
    set({ unitId: id || null, unit: isHers ? typed.unit : (nameOf(id) ?? '') });
  };
  return (
    <>
      {units && units.length > 0 && (
        <SelectField
          label="Your unit"
          value={unitId ?? ''}
          options={[{ value: '', label: 'No unit' }, ...units.map(({ id, label }) => ({ value: id, label }))]}
          onChange={choose}
        />
      )}
      <AskField
        label="Name of the unit"
        field="unit"
        help="This is the name that Claude sees."
        value={typed.unit}
        limit={limit}
        onChange={(unit) => set({ unitId, unit })}
      />
    </>
  );
}

/** A unit can go while the form is open. While the units cannot be listed, the main process decides. */
export const unitStillThere = (unitId: string | null, units: AskUnit[] | undefined): string | null =>
  units && !units.some(({ id }) => id === unitId) ? null : unitId;
