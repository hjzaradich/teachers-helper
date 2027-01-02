import { useId } from 'react';
import type { RubricDraft } from '../../../../shared/contract/grading';
import { RUBRIC_LIMITS, type RubricProblem } from '../../../../shared/grading/rubric';
import { blankLevel, NUMBER_LENGTH } from '../../../../shared/grading/rubric-draft';
import { Field } from '../../components/Field';

export type Criterion = RubricDraft['criteria'][number];

interface CriterionFieldsProps {
  criterion: Criterion;
  index: number;
  wordingOnly: boolean;
  problem: RubricProblem | null;
  /** The id of the text that says what the problem is. */
  problemId: string;
  onChange(next: Criterion): void;
  onRemove(): void;
  /** Where the focus goes once the change is on the screen, as a `data-path`. */
  onFocusNext(path: string): void;
  canRemove: boolean;
  /** The most characters of a level's description. A draft from Claude takes fewer than a rubric. */
  descriptionMax?: number;
}

export function CriterionFields(props: CriterionFieldsProps) {
  const { criterion, index, wordingOnly, problem, problemId, onChange, onRemove, onFocusNext, canRemove } = props;
  const { descriptionMax = RUBRIC_LIMITS.description } = props;
  const path = `criteria.${index}`;
  const number = index + 1;
  const { levels } = criterion;
  const errorAt = (at: string) => (problem?.path === at ? problemId : undefined);

  const setLevel = (at: number, patch: Partial<Criterion['levels'][number]>) =>
    onChange({ ...criterion, levels: levels.map((level, i) => (i === at ? { ...level, ...patch } : level)) });

  return (
    <fieldset className="grade-criterion">
      <legend>Criterion {number}</legend>
      <div className="grade-line">
        <div className="grade-wide">
          <Field
            type="text"
            label="Name"
            spellCheck
            maxLength={RUBRIC_LIMITS.name}
            value={criterion.name}
            errorId={errorAt(`${path}.name`)}
            data-path={`${path}.name`}
            onChange={(name) => onChange({ ...criterion, name })}
          />
        </div>
        <div className="grade-number">
          <Field
            type="text"
            label="Weight"
            inputMode="decimal"
            maxLength={NUMBER_LENGTH}
            readOnly={wordingOnly}
            value={criterion.weight}
            errorId={errorAt(`${path}.weight`)}
            data-path={`${path}.weight`}
            onChange={(weight) => onChange({ ...criterion, weight })}
          />
        </div>
      </div>

      <ol className="grade-levels">
        {levels.map((level, i) => (
          // The rows keep nothing of their own, so their place can be their key.
          <li key={i} role="group" aria-label={`Level ${i + 1}`}>
            <div className="grade-number">
              <Field
                type="text"
                label="Points"
                inputMode="decimal"
                maxLength={NUMBER_LENGTH}
                readOnly={wordingOnly}
                value={level.points}
                errorId={errorAt(`${path}.levels.${i}.points`)}
                data-path={`${path}.levels.${i}.points`}
                onChange={(points) => setLevel(i, { points })}
              />
            </div>
            <Description value={level.description} max={descriptionMax} onChange={(description) => setLevel(i, { description })} />
            {!wordingOnly && (
              <button
                type="button"
                className="grade-remove"
                aria-label={`Remove level ${i + 1} of criterion ${number}`}
                disabled={levels.length <= RUBRIC_LIMITS.fewestLevels}
                onClick={() => {
                  onFocusNext(`${path}.addLevel`);
                  onChange({ ...criterion, levels: levels.filter((_, at) => at !== i) });
                }}
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ol>

      {!wordingOnly && (
        <div className="grade-buttons">
          <button
            type="button"
            data-path={`${path}.addLevel`}
            aria-label={`Add level to criterion ${number}`}
            disabled={levels.length >= RUBRIC_LIMITS.levels}
            onClick={() => {
              onFocusNext(`${path}.levels.${levels.length}.points`);
              onChange({ ...criterion, levels: [...levels, blankLevel()] });
            }}
          >
            Add level
          </button>
          <button type="button" disabled={!canRemove} onClick={onRemove}>
            Remove criterion {number}
          </button>
        </div>
      )}
    </fieldset>
  );
}

function Description({ value, max, onChange }: { value: string; max: number; onChange(value: string): void }) {
  const id = useId();
  return (
    <div className="field grade-wide">
      <label htmlFor={id}>Description</label>
      <textarea
        id={id}
        rows={2}
        maxLength={max}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
