// A field with the bank under it, for the scoring screen: typing narrows, arrows and Enter choose.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import type { BankComment } from '../../../../shared/contract/grading';
import { fillName, findComments, KIND_LABELS, type Named } from '../../../../shared/grading/comment-text';

interface Props {
  bank: BankComment[];
  /** Null while names are hidden: then no name is drawn, and {name} is shown as it is. */
  student: Named | null;
  label: string;
  /** The entry as it is in the bank. The caller puts the name in and moves the focus. */
  onChoose(comment: BankComment): void;
  /** On Escape, after the focus is back where it was. */
  onClose(): void;
}

export function CommentPicker({ bank, student, label, onChoose, onClose }: Props) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  // Read while rendering for the first time, before the field takes the focus.
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const field = useRef<HTMLInputElement>(null);
  const id = useId();
  const listId = `${id}-list`;
  const optionId = (at: number) => `${id}-option-${at}`;
  const found = findComments(bank, query);
  // The bank can get shorter while this is open.
  const within = (at: number) => Math.max(0, Math.min(at, found.length - 1));
  const current = within(active);

  useEffect(() => field.current?.focus(), []);
  useEffect(() => {
    document.getElementById(optionId(current))?.scrollIntoView({ block: 'nearest' });
  }, [current, query]);

  const onKeyDown = (event: KeyboardEvent) => {
    // Shortcuts of the whole app, such as search, go on.
    if (event.metaKey || event.ctrlKey || event.nativeEvent.isComposing) return;
    event.stopPropagation();
    const { key } = event;
    if (key === 'ArrowDown') setActive(within(current + 1));
    else if (key === 'ArrowUp') setActive(within(current - 1));
    else if (key === 'Enter') {
      const chosen = found[current];
      if (chosen) onChoose(chosen);
    } else if (key === 'Escape') {
      opener?.focus();
      onClose();
    } else return;
    event.preventDefault();
  };

  return (
    <div className="grade-picker">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        ref={field}
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-expanded={found.length > 0}
        aria-controls={listId}
        aria-activedescendant={found.length > 0 ? optionId(current) : undefined}
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label={label}>
        {found.map((comment, at) => (
          <li
            key={comment.id}
            id={optionId(at)}
            role="option"
            aria-selected={at === current}
            // The field keeps the focus.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => onChoose(comment)}
          >
            <span>{student ? fillName(comment.text, student) : comment.text}</span>
            <span className="grade-picker-about">
              {comment.topic} · {KIND_LABELS[comment.kind]}
              {comment.draft && ' · Draft, not yet verified by you.'}
            </span>
          </li>
        ))}
      </ul>
      {found.length === 0 && (
        <p className="help" role="status">
          {bank.length === 0 ? 'The comment bank is empty.' : 'No comment matches.'}
        </p>
      )}
    </div>
  );
}
