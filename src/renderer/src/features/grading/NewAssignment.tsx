// The form for a new assignment, which is also how one is changed.
import { useId, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { AssignmentSummary, Rubric } from '../../../../shared/contract/grading';
import type { ClassInfo } from '../../../../shared/contract/people';
import { localDate } from '../../../../shared/dates';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { ASSIGNMENT_TITLE_LENGTH } from '../../../../shared/grading/rubric';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';

export function NewAssignment() {
  const classes = useQuery('classes:list', undefined, ['class', 'enrolment']);
  const rubrics = useQuery('rubrics:list', undefined, ['rubric']);
  const navigate = useNavigate();
  const back = () => void navigate('/grading');

  return (
    <main className="screen">
      <p className="back">
        <Link to="/grading">Back to assignments</Link>
      </p>
      <h1>New assignment</h1>
      <ErrorText text={classes.error ?? rubrics.error} />
      {classes.data?.length === 0 && (
        <p>
          An assignment is for a class. <Link to="/classes">Add a class in Classes</Link> first.
        </p>
      )}
      {rubrics.data?.length === 0 && (
        <p>
          An assignment is scored with a rubric. <Link to="/grading/rubrics">Write one in Rubrics</Link> first.
        </p>
      )}
      {!!classes.data?.length && !!rubrics.data?.length && (
        <AssignmentForm assignment={null} classes={classes.data} rubrics={rubrics.data} onDone={back} onCancel={back} />
      )}
    </main>
  );
}

interface FormProps {
  /** Null for a new one. */
  assignment: AssignmentSummary | null;
  classes: ClassInfo[];
  /** To choose from for a new one. */
  rubrics: Rubric[];
  onDone(): void;
  onCancel(): void;
}

export function AssignmentForm({ assignment, classes, rubrics, onDone, onCancel }: FormProps) {
  const [title, setTitle] = useState(assignment?.title ?? '');
  const [day, setDay] = useState(() => assignment?.day ?? localDate(new Date()));
  const [rubricId, setRubricId] = useState('');
  const [chosen, setChosen] = useState(() => assignment?.classes.map(({ id }) => id) ?? []);
  const { error, run } = useAction();
  const rubricFieldId = useId();

  // Practice and real classes cannot share one. An assignment keeps the kind it began with.
  const kind = assignment ? assignment.practice : classes.find(({ id }) => chosen.includes(id))?.practice;
  const names = distinctLabels(classes.map(({ name }) => name));
  const titles = distinctLabels(rubrics.map((rubric) => rubric.title));

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (assignment) {
        await invoke('assignments:update', { id: assignment.id, title, day, classIds: chosen });
      } else {
        if (!rubricId) return 'Choose a rubric.';
        await invoke('assignments:create', { title, day, rubricId, classIds: chosen });
      }
      onDone();
    });
  };

  return (
    <form
      className="grade-assignment-form"
      aria-label={assignment ? 'Edit assignment' : 'New assignment'}
      onSubmit={save}
      onKeyDown={onEscape(onCancel)}
    >
      <Field type="text" label="Title" spellCheck maxLength={ASSIGNMENT_TITLE_LENGTH} autoFocus value={title} onChange={setTitle} />
      <Field type="date" label="Date" value={day} onChange={setDay} />
      {!assignment && (
        <div className="field">
          <label htmlFor={rubricFieldId}>Rubric</label>
          <select id={rubricFieldId} value={rubricId} onChange={(event) => setRubricId(event.target.value)}>
            <option value="">Choose a rubric</option>
            {rubrics.map(({ id, draft }, i) => (
              <option key={id} value={id}>
                {titles[i]}
                {draft && ' (draft)'}
              </option>
            ))}
          </select>
        </div>
      )}
      <fieldset>
        <legend>Classes</legend>
        {classes.map(({ id, practice }, i) => (
          <label key={id} className="grade-check">
            <input
              type="checkbox"
              checked={chosen.includes(id)}
              disabled={kind !== undefined && practice !== kind && !chosen.includes(id)}
              onChange={(event) =>
                setChosen(event.target.checked ? [...chosen, id] : chosen.filter((one) => one !== id))
              }
            />
            {names[i]}
            {practice && ' (practice)'}
          </label>
        ))}
        {classes.some((c) => c.practice) && classes.some((c) => !c.practice) && (
          <p className="help">Practice classes and real classes cannot share an assignment.</p>
        )}
      </fieldset>
      {classes.some((c) => c.practice) && <PracticeNote />}
      <ErrorText text={error} />
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          {assignment ? 'Save' : 'Create assignment'}
        </button>
      </div>
    </form>
  );
}
