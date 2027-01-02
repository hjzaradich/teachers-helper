// Every assignment, with how far each class is. From here to the scoring screen.
import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { AssignmentSummary } from '../../../../shared/contract/grading';
import type { ClassInfo } from '../../../../shared/contract/people';
import { localDate } from '../../../../shared/dates';
import { longDate } from '../../../../shared/labs/words';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { AssignmentForm } from './NewAssignment';

const TABLES = ['assignment', 'assignment_class', 'class', 'enrolment', 'student', 'score'];

export function Assignments() {
  const assignments = useQuery('assignments:list', undefined, TABLES);
  const classes = useQuery('classes:list', undefined, ['class', 'enrolment']);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const list = assignments.data ?? [];

  return (
    <main className="screen">
      <h1 ref={heading} tabIndex={-1}>
        Grading
      </h1>
      <div className="grade-head">
        <p className="help">Choose a class of an assignment to score it.</p>
        <button type="button" onClick={() => void navigate('/grading/new')}>
          New assignment
        </button>
      </div>
      {list.some((a) => a.practice) && <PracticeNote />}
      <ErrorText text={error ?? assignments.error ?? classes.error} />
      {assignments.data?.length === 0 && <p className="help">No assignments yet.</p>}
      {list.length > 0 && (
        <ul className="grade-list">
          {list.map((assignment) => (
            <Row
              key={assignment.id}
              assignment={assignment}
              classes={classes.data ?? []}
              onDelete={() =>
                void run(async () => {
                  await invoke('assignments:delete', { id: assignment.id });
                  heading.current?.focus();
                })
              }
            />
          ))}
        </ul>
      )}
    </main>
  );
}

function progress({ final, counts }: AssignmentSummary['classes'][number]): string {
  if (final) return 'Final';
  const { open, scored, missing, excused } = counts;
  const done = `${scored} of ${open + scored + missing + excused} scored`;
  return [done, missing && `${missing} missing`, excused && `${excused} excused`].filter(Boolean).join(', ');
}

function deleteQuestion({ title, classes }: AssignmentSummary): string {
  const scores = classes.reduce((sum, { counts }) => sum + counts.scored + counts.missing + counts.excused, 0);
  const how = scores === 0 ? '' : scores === 1 ? ' 1 score goes with it.' : ` ${scores} scores go with it.`;
  return `Delete “${title}”?${how} Its levels and comments are deleted too, and you cannot get them back.`;
}

interface RowProps {
  assignment: AssignmentSummary;
  classes: ClassInfo[];
  onDelete(): void;
}

function Row({ assignment, classes, onDelete }: RowProps) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const wasEditing = useRef(false);
  const { id, title, day } = assignment;

  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);

  return (
    <li aria-label={title}>
      {editing ? (
        <AssignmentForm
          assignment={assignment}
          classes={classes}
          rubrics={[]}
          onDone={() => setEditing(false)}
          onCancel={() => setEditing(false)}
        />
      ) : (
        <>
          <div className="grade-row">
            <div className="grade-name">
              <strong>{title}</strong>
              <span className="help">{longDate(day, localDate(new Date()))}</span>
            </div>
            <div className="grade-buttons">
              <button type="button" aria-label={`Edit ${title}`} ref={editButton} onClick={() => setEditing(true)}>
                Edit
              </button>
              <button type="button" aria-label={`Delete ${title}`} ref={deleteButton} onClick={() => setAsking(true)}>
                Delete
              </button>
            </div>
          </div>
          {assignment.classes.length === 0 && <p className="help">Its class was deleted.</p>}
          <div className="grade-classes">
            {assignment.classes.map((c) => (
              <Link key={c.id} to={`/grading/${id}/${c.id}`}>
                {c.name}: {progress(c)}
              </Link>
            ))}
          </div>
        </>
      )}
      {asking && (
        <Question
          text={deleteQuestion(assignment)}
          yes="Delete assignment"
          no="Keep it"
          onYes={onDelete}
          onNo={() => {
            setAsking(false);
            deleteButton.current?.focus();
          }}
        />
      )}
    </li>
  );
}
