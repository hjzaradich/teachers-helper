import { createContext, useContext, useId } from 'react';
import { ErrorText } from '../../../components/ErrorText';
import { Field } from '../../../components/Field';
import { limitText, type FieldProblem, type Limit } from './limits';

/** The field that keeps the request from being added, if there is one. */
export const AskProblem = createContext<FieldProblem | null>(null);

/** The error about a field, and the id to tie it to the field with. */
export function useFieldProblem(field: string, label: string): { errorId: string | undefined; error: string | null } {
  const id = useId();
  const problem = useContext(AskProblem);
  if (problem?.field !== field) return { errorId: undefined, error: null };
  return { errorId: id, error: `“${label}” ${problem.text}.` };
}

interface AskFieldProps {
  label: string;
  /** Its name in what she typed, which is also how a problem names it. */
  field: string;
  value: string;
  /** Always said beside the field. */
  limit: Limit;
  help?: string;
  /** For a longer text. The field then has several lines, and grows with what is in it. */
  long?: boolean;
  onChange(value: string): void;
}

/** A field of a form that asks Claude for something. Numbers are typed as text too, as in the lab editor. */
export function AskField({ label, field, value, limit, help, long, onChange }: AskFieldProps) {
  const id = useId();
  const { errorId, error } = useFieldProblem(field, label);
  const words = [help, limitText(limit)].filter(Boolean).join(' ');
  const number = !('max' in limit);
  return (
    <div className={number ? 'ask-number' : undefined}>
      {!long ? (
        <Field
          type="text"
          inputMode={number ? 'decimal' : undefined}
          spellCheck={!number}
          data-field={field}
          {...{ label, value, errorId, onChange, help: words }}
        />
      ) : (
        <div className="field">
          <label htmlFor={id}>{label}</label>
          <textarea
            id={id}
            value={value}
            data-field={field}
            aria-invalid={errorId !== undefined}
            aria-describedby={[`${id}-help`, errorId].filter(Boolean).join(' ')}
            onChange={(event) => onChange(event.target.value)}
          />
          <p className="help" id={`${id}-help`}>
            {words}
          </p>
        </div>
      )}
      <ErrorText text={error} id={errorId} />
    </div>
  );
}
