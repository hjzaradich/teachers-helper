import { useEffect, useRef, type ReactNode } from 'react';

interface RowsProps<T> {
  items: T[];
  /** `index` is the place the new row gets. */
  onAdd(index: number): void;
  onRemove(index: number): void;
  onItem(index: number, next: T): void;
  /** What one row is called, as in "Material". */
  name: string;
  /** Where the list is in the lab, as in "materials". */
  path: string;
  max: number;
  /** For rows of a single field, which the row's own name can label. */
  plain?: boolean;
  children(item: T, row: { change(next: T): void; path: string; label: string }): ReactNode;
}

/** What `Rows` needs to edit a list that is changed as a whole. */
export function listOf<T>(items: T[], onChange: (items: T[]) => void, blank: T) {
  return {
    items,
    onAdd: (index: number) => onChange([...items.slice(0, index), blank, ...items.slice(index)]),
    onRemove: (index: number) => onChange(items.filter((_, i) => i !== index)),
    onItem: (index: number, next: T) => onChange(items.map((item, i) => (i === index ? next : item))),
  };
}

/** A list she can add to and remove from. Focus goes to a new row, or to the one in the place of a removed one. */
export function Rows<T>({ items, onAdd, onRemove, onItem, name, path, max, plain, children }: RowsProps<T>) {
  const list = useRef<HTMLUListElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const focusNext = useRef<number | null>(null);

  useEffect(() => {
    if (focusNext.current === null) return;
    const row = list.current?.children[Math.min(focusNext.current, items.length - 1)];
    focusNext.current = null;
    (row?.querySelector<HTMLElement>('input, textarea') ?? addButton.current)?.focus();
  }, [items.length]);

  const full = items.length >= max;
  const add = (index: number) => {
    focusNext.current = index;
    onAdd(index);
  };
  const remove = (index: number) => {
    focusNext.current = index;
    onRemove(index);
  };

  return (
    <>
      {items.length > 0 && (
        <ul className="lab-rows" ref={list}>
          {items.map((item, index) => {
            const label = `${name} ${index + 1}`;
            const fields = children(item, { change: (next) => onItem(index, next), path: `${path}.${index}`, label });
            return (
              // The rows keep nothing of their own, so their place can be their key.
              <li key={index} className={plain ? 'lab-plain' : undefined}>
                {plain ? (
                  fields
                ) : (
                  <fieldset>
                    <legend>{label}</legend>
                    {fields}
                  </fieldset>
                )}
                <button
                  type="button"
                  className="lab-insert"
                  aria-label={`Insert below ${label.toLowerCase()}`}
                  disabled={full}
                  onClick={() => add(index + 1)}
                >
                  Insert below
                </button>
                <button type="button" aria-label={`Remove ${label.toLowerCase()}`} onClick={() => remove(index)}>
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <button type="button" ref={addButton} disabled={full} onClick={() => add(items.length)}>
        Add {name.toLowerCase()}
      </button>
    </>
  );
}
