import { useId } from 'react';
import './style.css';

/** The outlines and question sets of a unit, for the unit's page. With null, those without a unit, if there are any. */
export function PlansPanel({ unitId }: { unitId: string | null }) {
  const id = useId();
  if (unitId === null) return null;
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>Outlines and questions</h2>
      <p className="help">Lesson outlines and question sets that you approve will be listed here.</p>
    </section>
  );
}
