import { createContext, useContext, useId } from 'react';
import type { Problem } from '../../../../shared/labs/draft';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';

/** The field that kept the lab, or a planned run of it, from being saved, if there is one. */
export const ProblemContext = createContext<Problem | null>(null);

interface FieldProps {
  label: string;
  /** Where its value is in what is saved, as in "materials.0.amount". */
  path: string;
  value: string;
  onChange(value: string): void;
}

function useProblem(path: string, label: string) {
  const id = useId();
  const problem = useContext(ProblemContext);
  if (problem?.path !== path) return { errorId: undefined, error: null };
  return { errorId: id, error: `Not saved yet. “${label}” ${problem.text}.` };
}

interface TextFieldProps extends FieldProps {
  help?: string;
  autoFocus?: boolean;
  /** A number is typed as text too: a number field would hide what it cannot read. */
  number?: boolean;
}

export function TextField({ label, path, number, ...input }: TextFieldProps) {
  const { errorId, error } = useProblem(path, label);
  return (
    <div className={number ? 'lab-number' : 'lab-text'}>
      <Field
        {...input}
        type="text"
        label={label}
        inputMode={number ? 'decimal' : undefined}
        spellCheck={!number}
        errorId={errorId}
        data-path={path}
      />
      <ErrorText text={error} id={errorId} />
    </div>
  );
}

/** A day, as YYYY-MM-DD, or empty while it is not a whole date. */
export function DateField({ label, path, ...input }: FieldProps & { min: string }) {
  const { errorId, error } = useProblem(path, label);
  return (
    <div className="lab-date">
      {/* Without an end, a year could be typed with six digits. */}
      <Field {...input} type="date" max="9999-12-31" label={label} errorId={errorId} autoFocus data-path={path} />
      <ErrorText text={error} id={errorId} />
    </div>
  );
}

/** For longer texts. It grows with what is in it. */
export function TextArea({ label, path, value, onChange }: FieldProps) {
  const id = useId();
  const { errorId, error } = useProblem(path, label);
  return (
    <div className="lab-text">
      <div className="field">
        <label htmlFor={id}>{label}</label>
        <textarea
          id={id}
          rows={2}
          value={value}
          aria-invalid={errorId !== undefined}
          aria-describedby={errorId}
          data-path={path}
          onChange={(event) => onChange(event.target.value)}
        />
      </div>
      <ErrorText text={error} id={errorId} />
    </div>
  );
}

interface SelectFieldProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange(value: T): void;
}

export function SelectField<T extends string>({ label, value, options, onChange }: SelectFieldProps<T>) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as T)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}
