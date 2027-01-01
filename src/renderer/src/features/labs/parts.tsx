import { useId, type ReactNode } from 'react';
import { SDS_NOTE } from '../../../../shared/labs/words';

export function Part({ title, empty, children }: { title: string; empty?: boolean; children: ReactNode }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {empty ? <p className="help">Nothing here yet.</p> : children}
    </section>
  );
}

interface TableProps {
  caption?: string;
  columns: string[];
  /** For a list of things: a name, an amount and a note. */
  items?: boolean;
  children: ReactNode;
}

export function Table({ caption, columns, items, children }: TableProps) {
  return (
    <table className={items ? 'lab-table lab-items' : 'lab-table'}>
      {caption && <caption>{caption}</caption>}
      <thead>
        <tr>
          {columns.map((column, i) => (
            <th key={i} scope="col">
              {column}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

/** A lab never leaves out that a Safety Data Sheet must be read. */
export function MaterialNote({ sds, note }: { sds: boolean; note: string }) {
  return (
    <>
      {sds && <strong>{SDS_NOTE} </strong>}
      {note}
    </>
  );
}
