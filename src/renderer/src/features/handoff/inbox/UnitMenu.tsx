import { useId, type RefObject } from 'react';
import type { Draft } from '../../../../../shared/contract/handoff';
import { ErrorText } from '../../../components/ErrorText';
import { useUnits } from '../../../hooks/useUnits';

interface Props {
  draft: Draft;
  value: string | null;
  error: string | null;
  menu: RefObject<HTMLSelectElement | null>;
  onChange(unitId: string | null): void;
}

/** Which unit the draft is for. */
export function UnitMenu({ draft, value, error, menu, onChange }: Props) {
  const id = useId();
  const errorId = useId();
  const units = useUnits() ?? [];
  return (
    <div className="field handoff-unit">
      <label htmlFor={id}>Unit</label>
      <select
        id={id}
        ref={menu}
        value={value ?? ''}
        aria-invalid={error !== null}
        aria-describedby={error ? errorId : undefined}
        onChange={(event) => onChange(event.target.value || null)}
      >
        <option value="">No unit</option>
        {/* Until the units are listed. */}
        {draft.unitId !== null && !units.some((unit) => unit.id === draft.unitId) && (
          <option value={draft.unitId}>{draft.unitName}</option>
        )}
        {units.map((unit) => (
          <option key={unit.id} value={unit.id}>
            {unit.label}
          </option>
        ))}
      </select>
      <ErrorText text={error} id={errorId} />
    </div>
  );
}
