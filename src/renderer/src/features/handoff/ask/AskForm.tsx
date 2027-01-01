import { useEffect, useRef, type ReactNode } from 'react';
import { ErrorText } from '../../../components/ErrorText';
import { SelectField } from '../../labs/fields';
import { AskField, AskProblem } from './fields';
import type { Limit } from './limits';
import type { AskUnit, useAskForm, UnitTyped } from './useAskForm';

/** What is around the fields of every form. `AskScreen` has the title and what she must not type. */
export function AskForm({
  form: { problem, error, busy, addedWithout, submit, cancel, changing },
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
          submit();
        }}
      >
        {children}
        <ErrorText text={error} />
        <div className="actions">
          {/* Always there, because only a change inside it is read out. */}
          <p role="status">
            {busy && (changing ? 'Saving…' : 'Adding to the outbox…')}
            {addedWithout &&
              (changing
                ? 'Saved without what you typed since. That is still here, and you can save it too.'
                : 'Added without what you typed since. That is still here, and adding it makes another request.')}
          </p>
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

interface UnitMenuProps {
  typed: UnitTyped;
  units: AskUnit[] | undefined;
  set(patch: UnitTyped): void;
}

/** The unit that the draft goes into. Not there while she has no units. */
export function UnitMenu({ typed, units, set }: UnitMenuProps) {
  if (!units || units.length === 0) return null;
  const unitId = unitStillThere(typed.unitId, units);
  const choose = (id: string) => {
    const nameOf = (one: string | null) => units.find((unit) => unit.id === one)?.name;
    if (typed.unit === undefined) return set({ unitId: id || null });
    // A name that she wrote herself stays.
    const isHers = typed.unit.trim() !== '' && typed.unit !== nameOf(unitId);
    set({ unitId: id || null, unit: isHers ? typed.unit : (nameOf(id) ?? '') });
  };
  return (
    <SelectField
      label="Your unit"
      value={unitId ?? ''}
      options={[{ value: '', label: 'No unit' }, ...units.map(({ id, label }) => ({ value: id, label }))]}
      onChange={choose}
    />
  );
}

/** The name of the unit as Claude gets it. */
export function UnitName({ value, limit, onChange }: { value: string; limit: Limit; onChange(unit: string): void }) {
  return <AskField label="Name of the unit" field="unit" help="This is the name that Claude sees." {...{ value, limit, onChange }} />;
}

/** A unit can go while the form is open. While the units cannot be listed, the main process decides. */
export const unitStillThere = (unitId: string | null, units: AskUnit[] | undefined): string | null =>
  units && !units.some(({ id }) => id === unitId) ? null : unitId;
