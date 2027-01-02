import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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
  /** Names the rows A, B, C in place of 1, 2, 3. */
  lettered?: boolean;
  /** Of the heading of each row. */
  level: 2 | 3 | 4;
  /** Shown beside the heading of a row. */
  aside?(item: T, index: number): ReactNode;
  /** True for a row that is too much work to lose by one press. */
  askFirst?(item: T): boolean;
  children(item: T, row: { change(next: T): void; index: number; label: string }): ReactNode;
}

type Does = 'up' | 'down' | 'remove';

let keysMade = 0;
const newKey = () => (keysMade += 1);

const letterOf = (index: number) => String.fromCharCode(65 + index);

/**
 * A list she can add to, remove from and put in another order. Focus goes along with a row that is moved, to the
 * first field of a new one, and to the row in the place of a removed one.
 */
export function PlanRows<T>({ items, onChange, blank, name, of, max, lettered, level, aside, askFirst, children }: PlanRowsProps<T>) {
  const list = useRef<HTMLUListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<{ row: number; on: Does | 'field' } | null>(null);
  // A row keeps its key when it moves, and so does all that is open inside it, such as a question about a row of its own.
  const [keys, setKeys] = useState(() => items.map(newKey));
  if (keys.length !== items.length) setKeys(items.map((_, i) => keys[i] ?? newKey()));
  /** The key of the row that the question is about. */
  const [asking, setAsking] = useState<number | null>(null);
  const id = useId();

  // Part of the render that changes the rows. An effect that runs later could still be that of an earlier render, such as
  // one for a save that answered, and would look for the new row among the old ones.
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    const { row, on } = focusNext.current;
    focusNext.current = null;
    const item = list.current?.children[Math.min(row, items.length - 1)];
    // A row can have rows of its own, with buttons like these.
    const button = (does: Does) => item?.querySelector<HTMLElement>(`:scope > div > .plan-row-buttons > [data-does="${does}"]:enabled`);
    const target =
      on === 'field'
        ? item?.querySelector<HTMLElement>('input:not([type="checkbox"], [type="radio"]), textarea')
        : // At either end, the button that brought it there is off.
          (button(on) ?? button(on === 'up' ? 'down' : 'up'));
    (target ?? addButton.current)?.focus();
  });

  /** `arrange` does the same to the rows and to their keys. */
  const change = (arrange: <R>(rows: R[], added: () => R) => R[], row: number, on: Does | 'field') => {
    focusNext.current = { row, on };
    setAsking(null);
    setKeys(arrange(keys, newKey));
    onChange(arrange(items, () => blank));
  };
  const add = (index: number) =>
    change((rows, added) => [...rows.slice(0, index), added(), ...rows.slice(index)], index, 'field');
  const remove = (index: number) => change((rows) => rows.filter((_, i) => i !== index), index, 'field');
  const move = (index: number, does: 'up' | 'down') => {
    const to = does === 'up' ? index - 1 : index + 1;
    change((rows) => moved(rows, index, to), to, does);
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
            const place = lettered ? letterOf(index) : index + 1;
            const label = `${name} ${place}`;
            const which = `${name.toLowerCase()} ${place}${of ? ` of ${of}` : ''}`;
            const headingId = `${id}-${index}`;
            return (
              <li key={keys[index]}>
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
                  {asking === keys[index] && (
                    <Question
                      text={`Remove ${which} and everything in it? You cannot get it back.`}
                      yes={`Remove ${name.toLowerCase()} ${place}`}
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
                      onClick={() => (askFirst?.(item) ? setAsking(keys[index]!) : remove(index))}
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
