import { useCallback, useEffect, useId, useMemo, useRef, useState, type FocusEvent } from 'react';
import { Link, useBlocker, useLocation, useNavigate, useParams } from 'react-router';
import type { KeptRubricEdit, Rubric, RubricEdit } from '../../../../shared/contract/grading';
import {
  changesMoreThanWording,
  problemIn,
  RUBRIC_LIMITS,
  WORDING_ONLY,
  type RubricProblem,
} from '../../../../shared/grading/rubric';
import {
  blankCriterion,
  blankDraft,
  fromDraft,
  ontoWording,
  sameDraft,
  toDraft,
} from '../../../../shared/grading/rubric-draft';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useKeptEdit } from '../../hooks/useKeptEdit';
import { useQuery } from '../../hooks/useQuery';
import { momentText } from '../../moment-text';
import { onEscape } from '../../on-escape';
import { CriterionFields } from './CriterionFields';

const NOT_KEPT = 'What you type is not being kept at the moment. Save your changes so that you do not lose them.';

interface Details {
  rubric: Rubric;
  assignment: { id: string; title: string } | null;
  wordingOnly: boolean;
}

export function NewRubric() {
  return <EditorWithEdit details={null} />;
}

export function EditRubric() {
  const { id = '' } = useParams();
  const details = useQuery('rubrics:get', { id }, ['rubric', 'criterion', 'level', 'criterion_score', 'assignment']);
  if (details.data) return <EditorWithEdit key={id} details={details.data} />;
  return (
    <main className="screen">
      <p className="back">
        <Link to="/grading/rubrics">Back to rubrics</Link>
      </p>
      {details.error && <h1>Edit rubric</h1>}
      <ErrorText text={details.error} />
    </main>
  );
}

/** Waits until it is known if there is an edit to bring back, which must not replace what she types. */
function EditorWithEdit({ details }: { details: Details | null }) {
  const kept = useQuery('rubrics:getEdit', { id: details?.rubric.id ?? null }, []);
  const [discarded, setDiscarded] = useState(0);
  if (kept.data !== undefined) {
    return (
      <Editor
        key={discarded}
        details={details}
        kept={discarded > 0 ? null : kept.data}
        onDiscarded={() => setDiscarded(discarded + 1)}
      />
    );
  }
  return (
    <main className="screen">
      {kept.error && <h1>{details ? 'Edit rubric' : 'New rubric'}</h1>}
      <ErrorText text={kept.error} />
    </main>
  );
}

interface EditorProps {
  /** Null for a new one. */
  details: Details | null;
  /** What she typed before and did not save. */
  kept: KeptRubricEdit | null;
  onDiscarded(): void;
}

/** What she types stays when the rubric is read again. */
function Editor({ details, kept, onDiscarded }: EditorProps) {
  const id = details?.rubric.id ?? null;
  const wordingOnly = details?.wordingOnly ?? false;
  const assignment = details?.assignment ?? null;
  const [first] = useState(() => (details ? toDraft(details.rubric) : blankDraft()));
  // Levels may have been chosen since she began. What she changed beyond the words cannot be saved then.
  const [narrowed] = useState(
    () => kept !== null && wordingOnly && changesMoreThanWording(fromDraft(id, first), fromDraft(id, kept.draft)),
  );
  const [draft, setDraft] = useState(() => (kept ? (narrowed ? ontoWording(first, kept.draft) : kept.draft) : first));
  const [problem, setProblem] = useState<RubricProblem | null>(null);
  const { error, run } = useAction();
  const navigate = useNavigate();
  const heading = useRef<HTMLHeadingElement>(null);
  const screen = useRef<HTMLElement>(null);
  const saved = useRef(false);
  const focusNext = useRef<string | null>(null);
  const problemId = useId();
  const broughtBackId = useId();
  // Where she came from if that is a scoring screen, or the list of templates, or for a copy the assignments.
  const cameFrom = (useLocation().state as { back?: string } | null)?.back;
  const back = cameFrom ?? (assignment ? '/grading' : '/grading/rubrics');
  const backLabel = cameFrom ? 'Back to scoring' : assignment ? 'Back to assignments' : 'Back to rubrics';

  const changed = !sameDraft(draft, first);
  const [broughtBack, setBroughtBack] = useState(kept);
  // Once she has undone all of it, there is nothing left of it. But what cannot be brought back any more,
  // because scores exist now, stays until she discards it, even if nothing of it is on the screen.
  if (broughtBack && !changed && !narrowed) setBroughtBack(null);
  const from = broughtBack?.from ?? first;
  const edit = useMemo<RubricEdit>(() => ({ draft, from }), [draft, from]);
  const keeping = useKeptEdit({
    edit,
    changed: changed || narrowed,
    wasKept: kept !== null,
    sendOnLeave: true,
    keep: useCallback((edit: RubricEdit) => invoke('rubrics:keepEdit', { id, edit }), [id]),
    drop: useCallback(() => invoke('rubrics:dropEdit', { id }), [id]),
  });

  const blocker = useBlocker(useCallback(() => changed && !saved.current, [changed]));

  useEffect(() => {
    if (kept) heading.current?.focus();
  }, [kept]);

  const focusPath = (path: string) => screen.current?.querySelector<HTMLElement>(`[data-path="${path}"]`)?.focus();

  useEffect(() => {
    if (problem) focusPath(problem.path);
  }, [problem]);

  useEffect(() => {
    if (focusNext.current) focusPath(focusNext.current);
    focusNext.current = null;
  }, [draft]);

  const change = (next: typeof draft) => {
    setProblem(null);
    setDraft(next);
  };

  const withoutKeeping = async <T,>(step: () => Promise<T>): Promise<T> => {
    keeping.hold();
    try {
      return await step();
    } catch (thrown) {
      keeping.release();
      throw thrown;
    }
  };

  const save = () =>
    run(async () => {
      // Saving a starter that she has not changed would take its draft mark away.
      if (details && !changed) return void navigate(back, { replace: true });
      const input = fromDraft(id, draft);
      const found = problemIn(input);
      setProblem(found);
      if (found) return;
      await withoutKeeping(() => invoke('rubrics:save', input));
      saved.current = true;
      // If this fails, the edit is there the next time, and she can discard it then.
      if (id === null) await keeping.drop().catch(() => {});
      // She may have gone somewhere else in the meantime.
      if (!keeping.hasEnded()) void navigate(back, { replace: true });
    });

  const discard = () =>
    run(async () => {
      await withoutKeeping(keeping.drop);
      onDiscarded();
    });

  const accept = () =>
    run(async () => {
      await invoke('rubrics:accept', { id: details!.rubric.id });
      heading.current?.focus();
    });

  const leave = () => {
    keeping.leave();
    blocker.proceed?.();
  };

  const cancel = () => void navigate(back, { replace: true });

  // Where to go on after she has been asked and stays.
  const lastFocused = useRef<HTMLElement>(null);
  const noteFocus = (event: FocusEvent<HTMLElement>) => {
    if (!event.target.closest('[role="alertdialog"]')) lastFocused.current = event.target;
  };
  const stay = () => {
    blocker.reset?.();
    lastFocused.current?.focus();
  };

  const { criteria } = draft;

  return (
    <main className="screen grade-editor" ref={screen} onFocus={noteFocus} onKeyDown={onEscape(cancel)}>
      <p className="back">
        <Link to={back}>{backLabel}</Link>
      </p>
      <h1 ref={heading} tabIndex={-1} aria-describedby={broughtBack ? broughtBackId : undefined}>
        {details ? 'Edit rubric' : 'New rubric'}
      </h1>
      {assignment && (
        <p className="help">
          This is the copy for the assignment “{assignment.title}”. Changing it does not change your rubrics.
        </p>
      )}
      {details?.rubric.draft && (
        <div className="grade-status">
          <span className="draft">Draft, not yet verified by you.</span>
          <button type="button" onClick={() => void accept()}>
            This suits my class
          </button>
        </div>
      )}
      {broughtBack && (
        <BroughtBack
          textId={broughtBackId}
          keptAt={broughtBack.keptAt}
          isNew={details === null}
          narrowed={narrowed}
          rubricChanged={details !== null && !narrowed && !sameDraft(from, first)}
          onDiscard={() => void discard()}
        />
      )}
      {wordingOnly && <p className="grade-notice">{WORDING_ONLY}</p>}
      <p className="help">
        A criterion with weight 2 counts twice as much as one with weight 1. Levels are listed from most to fewest points once
        you save.
      </p>

      <div className="grade-title">
        <Field
          type="text"
          label="Title"
          spellCheck
          maxLength={RUBRIC_LIMITS.title}
          autoFocus={!kept}
          value={draft.title}
          errorId={problem?.path === 'title' ? problemId : undefined}
          data-path="title"
          onChange={(title) => change({ ...draft, title })}
        />
      </div>

      {criteria.map((criterion, i) => (
        // The rows keep nothing of their own, so their place can be their key.
        <CriterionFields
          key={i}
          index={i}
          criterion={criterion}
          wordingOnly={wordingOnly}
          problem={problem}
          problemId={problemId}
          canRemove={criteria.length > 1}
          onFocusNext={(path) => (focusNext.current = path)}
          onChange={(next) => change({ ...draft, criteria: criteria.map((one, at) => (at === i ? next : one)) })}
          onRemove={() => {
            focusNext.current = 'addCriterion';
            change({ ...draft, criteria: criteria.filter((_, at) => at !== i) });
          }}
        />
      ))}
      {!wordingOnly && (
        <button
          type="button"
          data-path="addCriterion"
          disabled={criteria.length >= RUBRIC_LIMITS.criteria}
          onClick={() => {
            focusNext.current = `criteria.${criteria.length}.name`;
            change({ ...draft, criteria: [...criteria, blankCriterion()] });
          }}
        >
          Add criterion
        </button>
      )}

      <div className="grade-save-bar">
        <ErrorText text={problem?.text ?? null} id={problemId} />
        <ErrorText text={error} />
        <ErrorText text={keeping.failing ? NOT_KEPT : null} />
        {blocker.state === 'blocked' && (
          <Question
            text="You have changes that are not saved."
            yes="Leave without saving"
            no="Keep editing"
            onYes={leave}
            onNo={stay}
          />
        )}
        <div className="actions">
          <button type="button" onClick={cancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={() => void save()}>
            Save
          </button>
        </div>
      </div>
    </main>
  );
}

interface BroughtBackProps {
  /** For what describes the screen with this. */
  textId: string;
  keptAt: string;
  isNew: boolean;
  /** True if only the wording of what she typed could be brought back. */
  narrowed: boolean;
  /** True if the rubric is no longer as it was when she began. */
  rubricChanged: boolean;
  onDiscard(): void;
}

/** At the top of the editor, over an edit that was kept. */
function BroughtBack({ textId, keptAt, isNew, narrowed, rubricChanged, onDiscard }: BroughtBackProps) {
  const [asking, setAsking] = useState(false);
  const discardButton = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const keepThem = () => {
    setAsking(false);
    discardButton.current?.focus();
  };
  return (
    <section aria-labelledby={headingId}>
      <div className="grade-notice">
        <div id={textId}>
          <h2 id={headingId}>Not saved yet</h2>
          <p>Here is what you typed, as it was on {momentText(keptAt)}.</p>
          {narrowed && <p>Scores have been added since you began, so only your changes to the wording are here.</p>}
          {rubricChanged && (
            <p>The rubric itself was changed after you began. Saving replaces it with what is on this screen.</p>
          )}
        </div>
        <button type="button" ref={discardButton} onClick={() => setAsking(true)}>
          Discard these changes
        </button>
      </div>
      {asking && (
        <Question
          text={
            isNew
              ? 'Discard this new rubric? You start with an empty one, and cannot get this one back.'
              : 'Discard your changes? You see the rubric as it is saved, and cannot get them back.'
          }
          yes="Discard changes"
          no="Keep them"
          onYes={onDiscard}
          onNo={keepThem}
        />
      )}
    </section>
  );
}
