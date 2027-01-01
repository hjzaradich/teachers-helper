import { useId, type ComponentProps } from 'react';

interface FieldProps extends Omit<ComponentProps<'input'>, 'id' | 'onChange'> {
  label: string;
  onChange(value: string): void;
}

/** A text field tied to its label. A passcode field unless `type` says otherwise. */
export function Field({ label, onChange, ...input }: FieldProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        type="password"
        autoComplete="off"
        spellCheck={false}
        {...input}
        id={id}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
