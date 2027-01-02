import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Rubric } from '../../../../shared/contract/grading';
import { distinctLabels } from '../../../../shared/distinct-labels';
import { copyOf } from '../../../../shared/grading/rubric-draft';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { momentText } from '../../moment-text';
import { AskLinks } from '../handoff/ask/AskLinks';

const DRAFT_NOTE = 'Draft, not yet verified by you.';

export function Rubrics() {
  const rubrics = useQuery('rubrics:list', undefined, ['rubric', 'criterion', 'level']);
  const unfinished = useQuery('rubrics:getEdit', { id: null }, ['draft']);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // The row whose title gets the focus once it is there.
  const [focusRow, setFocusRow] = useState<string | null>(null);

  useEffect(() => {
    const link = focusRow && list.current?.querySelector<HTMLElement>(`[data-rubric="${focusRow}"] a`);
    if (!link) return;
    link.focus();
    setFocusRow(null);
  }, [focusRow, rubrics.data]);

  const duplicate = (rubric: Rubric) => run(async () => setFocusRow((await invoke('rubrics:save', copyOf(rubric))).id));
  const accept = (rubric: Rubric) =>
    run(async () => {
      await invoke('rubrics:accept', { id: rubric.id });
      setFocusRow(rubric.id);
    });
  const remove = (rubric: Rubric) =>
    run(async () => {
      await invoke('rubrics:delete', { id: rubric.id });
      heading.current?.focus();
    });

  const labels = distinctLabels(rubrics.data?.map(({ title }) => title) ?? []);

  return (
    <main className="screen">
      <h1 ref={heading} tabIndex={-1}>
        Grading
      </h1>
      <div className="grade-head">
        <p className="help">An assignment gets its own copy, so changing a rubric here never changes a score.</p>
        <button type="button" onClick={() => void navigate('/grading/rubrics/new')}>
          New rubric
        </button>
      </div>
      <AskLinks unitId={null} kinds={['rubric-draft']} />
      {unfinished.data && (
        <div className="grade-notice">
          <p>You have a new rubric that is not saved yet, from {momentText(unfinished.data.keptAt)}.</p>
          <button type="button" onClick={() => void navigate('/grading/rubrics/new')}>
            Go on with it
          </button>
        </div>
      )}
      <ErrorText text={error ?? rubrics.error ?? unfinished.error} />
      {rubrics.data?.length === 0 && <p className="help">No rubrics. Choose New rubric to write one.</p>}
      {rubrics.data && rubrics.data.length > 0 && (
        <ul className="grade-list" ref={list}>
          {rubrics.data.map((rubric, i) => (
            <Row
              key={rubric.id}
              rubric={rubric}
              label={labels[i]!}
              onAccept={() => void accept(rubric)}
              onDuplicate={() => void duplicate(rubric)}
              onDelete={() => void remove(rubric)}
            />
          ))}
        </ul>
      )}
    </main>
  );
}

interface RowProps {
  rubric: Rubric;
  /** The title, told apart from an equal one. */
  label: string;
  onAccept(): void;
  onDuplicate(): void;
  onDelete(): void;
}

function Row({ rubric, label, onAccept, onDuplicate, onDelete }: RowProps) {
  const unfinished = useQuery('rubrics:getEdit', { id: rubric.id }, ['draft']);
  const [asking, setAsking] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const count = rubric.criteria.length;
  const path = `/grading/rubrics/${rubric.id}`;

  const keep = () => {
    setAsking(false);
    deleteButton.current?.focus();
  };

  return (
    <li data-rubric={rubric.id} aria-label={label}>
      <div className="grade-row">
        <div className="grade-name">
          <Link to={path}>{label}</Link>
          <span className="help">{count === 1 ? '1 criterion' : `${count} criteria`}</span>
        </div>
        <div className="grade-buttons">
          <button type="button" aria-label={`Duplicate ${label}`} onClick={onDuplicate}>
            Duplicate
          </button>
          <button type="button" aria-label={`Delete ${label}`} ref={deleteButton} onClick={() => setAsking(true)}>
            Delete
          </button>
        </div>
      </div>
      {rubric.draft && (
        <div className="grade-status">
          <span className="draft">{DRAFT_NOTE}</span>
          <button type="button" aria-label={`This suits my class: ${label}`} onClick={onAccept}>
            This suits my class
          </button>
        </div>
      )}
      {unfinished.data && (
        <p className="grade-status">
          Changes not saved yet, from {momentText(unfinished.data.keptAt)}.{' '}
          <Link to={path} aria-label={`Go on with your changes to ${label}`}>
            Go on with your changes
          </Link>
        </p>
      )}
      {asking && (
        <Question
          text={`Delete “${label}”? You cannot get it back. Assignments keep their own copy.`}
          yes="Delete rubric"
          no="Keep it"
          onYes={onDelete}
          onNo={keep}
        />
      )}
    </li>
  );
}
