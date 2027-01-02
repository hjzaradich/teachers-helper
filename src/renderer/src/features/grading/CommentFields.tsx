// The kind and topic of a bank entry, for the bank and for saving a given comment to it.
import { useId } from 'react';
import type { CommentKind } from '../../../../shared/people/types';
import { COMMENT_KINDS, COMMENT_LIMITS, KIND_LABELS } from '../../../../shared/grading/comment-text';

export function KindSelect({ value, onChange }: { value: CommentKind; onChange(kind: CommentKind): void }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>Kind</label>
      <select id={id} value={value} onChange={(event) => onChange(event.target.value as CommentKind)}>
        {COMMENT_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {KIND_LABELS[kind]}
          </option>
        ))}
      </select>
    </div>
  );
}

interface SuggestingProps {
  label: 'Topic' | 'Unit';
  value: string;
  /** What is in the bank already. */
  suggestions: string[];
  errorId?: string;
  autoFocus?: boolean;
  onChange(value: string): void;
}

export function SuggestingField({ label, value, suggestions, errorId, autoFocus, onChange }: SuggestingProps) {
  const id = useId();
  const listId = `${id}-list`;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        list={listId}
        autoComplete="off"
        autoFocus={autoFocus}
        spellCheck
        maxLength={label === 'Topic' ? COMMENT_LIMITS.topic : COMMENT_LIMITS.unit}
        value={value}
        data-field={label.toLowerCase()}
        aria-invalid={errorId !== undefined}
        aria-describedby={errorId}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={listId}>
        {suggestions.map((one) => (
          <option key={one} value={one} />
        ))}
      </datalist>
    </div>
  );
}
