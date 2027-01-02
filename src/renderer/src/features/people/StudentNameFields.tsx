import { sortNameOf } from '../../../../shared/people/names';
import { Field } from '../../components/Field';
import { EmptyName } from './AsTypedForm';

export interface Names {
  name: string;
  sortName: string;
}

/**
 * What to save while she types. An empty name is not saved, and with it the sort name stays as it was,
 * unless she has typed one of her own.
 */
export const namesToSave = <T extends Names>(typed: T, opened: T): T =>
  typed.name.trim()
    ? typed
    : { ...typed, name: opened.name, sortName: typed.sortName.trim() ? typed.sortName : opened.sortName };

export function StudentNameFields({ typed, onChange }: { typed: Names; onChange(next: Partial<Names>): void }) {
  // A sort name of her own stays.
  const typeName = (name: string) =>
    onChange({ name, ...(typed.sortName === sortNameOf(typed.name) && { sortName: sortNameOf(name) }) });
  return (
    <>
      <Field label="Name" type="text" maxLength={100} autoFocus value={typed.name} onChange={typeName} />
      <EmptyName name={typed.name} />
      <Field
        label="Sorted by (last name first)"
        type="text"
        maxLength={200}
        value={typed.sortName}
        onChange={(sortName) => onChange({ sortName })}
      />
    </>
  );
}
