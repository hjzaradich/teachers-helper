import { useEffect, useRef, useState } from 'react';
import { RUBRIC_LIMITS } from '../../../../../shared/grading/rubric';
import { Field } from '../../../components/Field';
import { CriterionFields } from '../../grading/CriterionFields';
import '../../grading/style.css';
import type { DraftViewProps } from '../DraftViews';
import { toContent, toFields, totalOf, type Fields } from './rubric-fields';

/** The criteria are changed with the fields of the rubric editor. A new one cannot be added here. */
export function RubricDraftView({ content, leftOut, onChange }: DraftViewProps) {
  // What she typed, such as "1." on the way to "1.5", which the stored number does not keep.
  const [typed, setTyped] = useState<Fields | null>(null);
  const screen = useRef<HTMLDivElement>(null);
  const focusNext = useRef<string | null>(null);
  useEffect(() => {
    if (focusNext.current) screen.current?.querySelector<HTMLElement>(`[data-path="${focusNext.current}"]`)?.focus();
    focusNext.current = null;
  }, [typed]);

  const fields = typed && JSON.stringify(toContent(typed)) === JSON.stringify(content) ? typed : toFields(content);
  if (!fields) return <p className="help">This draft cannot be shown, because it is not a whole rubric. You can discard it.</p>;

  const { title, criteria } = fields;
  const total = totalOf(fields);
  const totalLine = (
    <p className="handoff-total">
      {total === null ? 'The total cannot be worked out while a number cannot be read.' : `Total: ${total} ${total === 1 ? 'point' : 'points'}`}
    </p>
  );
  if (!onChange) {
    return (
      <div className="handoff-rubric">
        {totalLine}
        {criteria.map((criterion, i) => (
          <section key={i} className="panel">
            <h2>{criterion.name}</h2>
            <p className="help">Weight {criterion.weight}</p>
            <ul className="handoff-levels">
              {criterion.levels.map((level, at) => (
                <li key={at}>
                  <strong>{level.points} {level.points === '1' ? 'point' : 'points'}:</strong> {level.description}
                </li>
              ))}
            </ul>
            <Basis text={criterion.basis} />
          </section>
        ))}
      </div>
    );
  }

  const change = (next: Fields) => {
    setTyped(next);
    onChange({ content: toContent(next), leftOut });
  };

  return (
    <div className="handoff-rubric grade-editor" ref={screen}>
      {totalLine}
      <p className="help">
        A criterion with weight 2 counts twice as much as one with weight 1. You can add more criteria under Rubrics once it
        is approved.
      </p>
      <div className="grade-title">
        <Field
          type="text"
          label="Title"
          spellCheck
          maxLength={RUBRIC_LIMITS.title}
          value={title}
          onChange={(next) => change({ ...fields, title: next })}
        />
      </div>
      {criteria.map((criterion, i) => (
        // The rows keep nothing of their own, so their place can be their key.
        <div key={i}>
          <CriterionFields
            index={i}
            criterion={criterion}
            wordingOnly={false}
            problem={null}
            problemId=""
            canRemove={criteria.length > 1}
            descriptionMax={1000} // as in rubricDraftSchema
            onFocusNext={(path) => (focusNext.current = path)}
            onChange={(next) =>
              change({ ...fields, criteria: criteria.map((one, at) => (at === i ? { ...next, basis: one.basis } : one)) })
            }
            onRemove={() => {
              focusNext.current = `criteria.${Math.min(i, criteria.length - 2)}.name`;
              change({ ...fields, criteria: criteria.filter((_, at) => at !== i) });
            }}
          />
          <Basis text={criterion.basis} />
        </div>
      ))}
    </div>
  );
}

function Basis({ text }: { text: string }) {
  return <p className="handoff-basis">{text ? `From your directions: “${text}”` : 'Added by Claude'}</p>;
}
