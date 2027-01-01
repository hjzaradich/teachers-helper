import { useId } from 'react';
import './style.css';

/** The outlines and question sets of a unit, for the unit's page. */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function PlansPanel(_props: { unitId: string }) {
  const id = useId();
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>Outlines and questions</h2>
      <p className="help">Lesson outlines and question sets that you approve will be listed here.</p>
    </section>
  );
}
