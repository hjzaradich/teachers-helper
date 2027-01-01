import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Question } from '../../components/Question';
import { moved } from './outline-edit';

interface PlanRowsProps<T> {
  items: T[];
  onChange(items: T[]): void;
  blank: T;
  /** What one row is called, as in "Part". */
  name: string;
  /** What the list belongs to, as in "day 1", if there are others like it on the page. */
  of?: string;
  max: number;
  /** Of the heading of each row. */
  level: 2 | 3 | 4;
  /** Shown beside the heading of a row. */
  aside?(item: T, index: number): ReactNode;
  /** True for a row that is too much work to lose by one press. */
  askFirst?(item: T): boolean;
  children(item: T, row: { change(next: T): void; index: number; label: string }): ReactNode;
}

type Does = 'up' | 'down' | 'remove';

/**
 * A list she can add to, remove from and put in another order. Focus goes along with a row that is moved, to the
 * first field of a new one, and to the row in the place of a removed one.
 */
export function PlanRows<T>({ items, onChange, blank, name, of, max, level, aside, askFirst, children }: PlanRowsProps<T>) {
  const list = useRef<HTMLUListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<{ row: number; on: Does | 'field' } | null>(null);
  const [asking, setAsking] = useState<number | null>(null);
  const id = useId();

  useEffect(() => {
    if (!focusNext.current) return;
    const { row, on } = focusNext.current;
    focusNext.current = null;
    const item = list.current?.children[Math.min(row, items.length - 1)];
    // A row can have rows of its own, with buttons like these.
    const button = (does: Does) => item?.querySelector<HTMLElement>(`:scope > div > .plan-row-buttons > [data-does="${does}"]:enabled`);
    const target =
      on === 'field'
        ? item?.querySelector<HTMLElement>('input, textarea')
        : // At either end, the button that brought it there is off.
          (button(on) ?? button(on === 'up' ? 'down' : 'up'));
    (target ?? addButton.current)?.focus();
  });

  const change = (next: T[], row: number, on: Does | 'field') => {
    focusNext.current = { row, on };
    setAsking(null);
    onChange(next);
  };
  const add = (index: number) => change([...items.slice(0, index), blank, ...items.slice(index)], index, 'field');
  const remove = (index: number) => change(items.filter((_, i) => i !== index), index, 'field');
  const move = (index: number, does: 'up' | 'down') => {
    const to = does === 'up' ? index - 1 : index + 1;
    change(moved(items, index, to), to, does);
  };
  const keep = (index: number) => {
    focusNext.current = { row: index, on: 'remove' };
    setAsking(null);
  };

  const full = items.length >= max;
  const Heading = `h${level}` as const;
  return (
    <>
      {items.length > 0 && (
        <ul className={`plan-rows plan-rows-${level}`} ref={list}>
          {items.map((item, index) => {
            const label = `${name} ${index + 1}`;
            const which = `${label.toLowerCase()}${of ? ` of ${of}` : ''}`;
            const headingId = `${id}-${index}`;
            return (
              // The rows keep nothing that must go with them, so their place can be their key.
              <li key={index}>
                <div role="group" aria-labelledby={headingId}>
                  <div className="plan-row-head">
                    <Heading id={headingId}>{label}</Heading>
                    {aside?.(item, index)}
                  </div>
                  {children(item, {
                    change: (next) => onChange(items.map((old, i) => (i === index ? next : old))),
                    index,
                    label: which,
                  })}
                  {asking === index && (
                    <Question
                      text={`Remove ${which} and everything in it? You cannot get it back.`}
                      yes={`Remove ${label.toLowerCase()}`}
                      no="Keep it"
                      onYes={() => remove(index)}
                      onNo={() => keep(index)}
                    />
                  )}
                  <div className="plan-row-buttons">
                    <button
                      type="button"
                      data-does="up"
                      aria-label={`Move up ${which}`}
                      disabled={index === 0}
                      onClick={() => move(index, 'up')}
                    >
                      Move up
                    </button>
                    <button
                      type="button"
                      data-does="down"
                      aria-label={`Move down ${which}`}
                      disabled={index === items.length - 1}
                      onClick={() => move(index, 'down')}
                    >
                      Move down
                    </button>
                    <button type="button" aria-label={`Insert below ${which}`} disabled={full} onClick={() => add(index + 1)}>
                      Insert below
                    </button>
                    <button
                      type="button"
                      data-does="remove"
                      aria-label={`Remove ${which}`}
                      onClick={() => (askFirst?.(item) ? setAsking(index) : remove(index))}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <button
        type="button"
        ref={addButton}
        aria-label={of && `Add ${name.toLowerCase()} to ${of}`}
        disabled={full}
        onClick={() => add(items.length)}
      >
        Add {name.toLowerCase()}
      </button>
    </>
  );
}
