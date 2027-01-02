import { useId } from 'react';
import { Link } from 'react-router';
import type { PlanInfo } from '../../../../shared/contract/plans';
import { ErrorText } from '../../components/ErrorText';
import { useQuery } from '../../hooks/useQuery';
import './style.css';

/** The outlines and question sets of a unit, for the unit's page. With null, those without a unit, if there are any. */
export function PlansPanel({ unitId }: { unitId: string | null }) {
  const id = useId();
  const outlines = useQuery('outlines:list', undefined, ['lesson_outline', 'unit']);
  const questions = useQuery('questions:list', undefined, ['question_set', 'unit']);
  const error = outlines.error ?? questions.error;
  const ofUnit = (plans: PlanInfo[] = []) => plans.filter((plan) => plan.unitId === unitId);
  const rows = [
    ...ofUnit(outlines.data).map((plan) => ({ ...plan, kind: 'Lesson outline', to: `/teaching/outlines/${plan.id}` })),
    ...ofUnit(questions.data).map((plan) => ({ ...plan, kind: 'Question set', to: `/teaching/questions/${plan.id}` })),
  ];
  if (unitId === null && rows.length === 0) return <ErrorText text={error} />;
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{unitId === null ? 'Outlines and questions without a unit' : 'Outlines and questions'}</h2>
      {rows.length > 0 && (
        <ul className="rows">
          {rows.map(({ id: planId, title, kind, to }) => (
            <li key={planId}>
              <div className="row">
                <Link to={to} draggable={false}>
                  {title}
                </Link>
                <span className="quiet">{kind}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
      {rows.length === 0 && outlines.data && questions.data && (
        <p className="help">Lesson outlines and question sets that you approve will be listed here.</p>
      )}
      <ErrorText text={error} />
    </section>
  );
}
