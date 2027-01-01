import { useId, type ComponentProps } from 'react';

interface FieldProps extends Omit<ComponentProps<'input'>, 'id' | 'onChange' | 'aria-invalid'> {
  label: string;
  /** A quiet line under the field. It is not announced while she types. */
  help?: string;
  /** The id of the error about this field, while there is one. */
  errorId?: string;
  onChange(value: string): void;
}

/** A text field tied to its label, help and error. A passcode field unless `type` says otherwise. */
export function Field({ label, help, errorId, onChange, 'aria-describedby': describedBy, ...input }: FieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        {...input}
        id={id}
        aria-invalid={errorId !== undefined}
        aria-describedby={[describedBy, help && helpId, errorId].filter(Boolean).join(' ') || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {help && (
        <p className="help" id={helpId}>
          {help}
        </p>
      )}
    </div>
  );
}
