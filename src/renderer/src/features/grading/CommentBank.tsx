import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import type { BankComment } from '../../../../shared/contract/grading';
import { COMMENT_KINDS, KIND_LABELS } from '../../../../shared/grading/comment-text';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { CommentForm } from './CommentForm';
import { topicsOf, unitsOf } from './topics';

const NEW = 'new';

export function CommentBank() {
  const bank = useQuery('comments:list', undefined, ['comment']);
  const [kind, setKind] = useState('');
  const [unit, setUnit] = useState('');
  const [adding, setAdding] = useState(false);
  // The ids of the entries that are open in a form. Several can be, so that opening one loses nothing.
  const [editing, setEditing] = useState<string[]>([]);
  const unsaved = useRef(new Set<string>());
  // What gets the focus once it is there: the Edit button of an entry, or New comment.
  const [focusNext, setFocusNext] = useState<string | null>(null);
  const { error, run } = useAction();
  const screen = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const kindId = useId();
  const unitId = useId();

  const blocker = useBlocker(useCallback(() => unsaved.current.size > 0, []));

  useEffect(() => {
    const target = focusNext && screen.current?.querySelector<HTMLElement>(`[data-focus="${focusNext}"]`);
    if (!target) return;
    target.focus();
    setFocusNext(null);
  }, [focusNext, bank.data, editing, adding]);

  const noteChanged = (key: string) => (changed: boolean) => {
    if (changed) unsaved.current.add(key);
    else unsaved.current.delete(key);
  };

  const close = (id: string) => {
    setEditing((open) => open.filter((one) => one !== id));
    setFocusNext(id);
  };

  // So that what was just saved is not hidden by a filter.
  const showAll = () => {
    setKind('');
    setUnit('');
  };

  const all = bank.data ?? [];
  const units = unitsOf(all);
  // The last entry of the chosen unit can be deleted or moved, and then the filter is off.
  const shownUnit = units.includes(unit) ? unit : '';
  // One that is open stays on the screen whatever the filters say.
  const shown = all.filter(
    (comment) => editing.includes(comment.id) || ((!kind || comment.kind === kind) && (!shownUnit || comment.unit === shownUnit)),
  );

  return (
    <main className="screen" ref={screen}>
      <h1 ref={heading} tabIndex={-1}>
        Grading
      </h1>
      <div className="grade-head">
        <p className="help">Comments to use again. Changing one here never changes what a student was already told.</p>
        <button type="button" data-focus={NEW} onClick={() => setAdding(true)}>
          New comment
        </button>
      </div>
      {blocker.state === 'blocked' && (
        <Question
          text="You have a comment that is not saved."
          yes="Leave without saving"
          no="Keep editing"
          onYes={() => blocker.proceed()}
          onNo={() => blocker.reset()}
        />
      )}
      <ErrorText text={error ?? bank.error} />
      {adding && (
        <CommentForm
          comment={null}
          bank={all}
          onChanged={noteChanged(NEW)}
          onSaved={(id) => {
            unsaved.current.delete(NEW);
            setAdding(false);
            showAll();
            setFocusNext(id);
          }}
          onCancel={() => {
            setAdding(false);
            setFocusNext(NEW);
          }}
        />
      )}

      <div className="grade-filters">
        <label htmlFor={kindId}>Show</label>
        <select id={kindId} value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="">All kinds</option>
          {COMMENT_KINDS.map((one) => (
            <option key={one} value={one}>
              {KIND_LABELS[one]}
            </option>
          ))}
        </select>
        <label htmlFor={unitId}>Unit</label>
        <select id={unitId} value={shownUnit} onChange={(event) => setUnit(event.target.value)}>
          <option value="">All units</option>
          {units.map((one) => (
            <option key={one} value={one}>
              {one}
            </option>
          ))}
        </select>
      </div>

      {bank.data && shown.length === 0 && (
        <p className="help">{all.length === 0 ? 'No comments. Choose New comment to write one.' : 'No comment matches.'}</p>
      )}
      {topicsOf(shown).map((topic) => (
        <section key={topic} className="grade-topic" aria-label={topic}>
          <h2>{topic}</h2>
          <ul className="grade-list">
            {shown
              .filter((comment) => comment.topic === topic)
              .map((comment) =>
                editing.includes(comment.id) ? (
                  <li key={comment.id}>
                    <CommentForm
                      comment={comment}
                      bank={all}
                      onChanged={noteChanged(comment.id)}
                      onSaved={() => {
                        unsaved.current.delete(comment.id);
                        showAll();
                        close(comment.id);
                      }}
                      onCancel={() => close(comment.id)}
                    />
                  </li>
                ) : (
                  <Row
                    key={comment.id}
                    comment={comment}
                    onEdit={() => setEditing([...editing, comment.id])}
                    onAccept={() =>
                      void run(async () => {
                        await invoke('comments:accept', { id: comment.id });
                        setFocusNext(comment.id);
                      })
                    }
                    onDelete={() =>
                      void run(async () => {
                        await invoke('comments:delete', { id: comment.id });
                        heading.current?.focus();
                      })
                    }
                  />
                ),
              )}
          </ul>
        </section>
      ))}
    </main>
  );
}

interface RowProps {
  comment: BankComment;
  onEdit(): void;
  onAccept(): void;
  onDelete(): void;
}

function Row({ comment, onEdit, onAccept, onDelete }: RowProps) {
  const [asking, setAsking] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const textId = useId();

  return (
    <li aria-labelledby={textId}>
      <div className="grade-row">
        <div>
          <p className="grade-text" id={textId}>
            {comment.text}
          </p>
          <p className="help">{[KIND_LABELS[comment.kind], comment.unit].filter(Boolean).join(' · ')}</p>
        </div>
        <div className="grade-buttons">
          <button type="button" data-focus={comment.id} aria-describedby={textId} onClick={onEdit}>
            Edit
          </button>
          <button type="button" ref={deleteButton} aria-describedby={textId} onClick={() => setAsking(true)}>
            Delete
          </button>
        </div>
      </div>
      {comment.draft && (
        <div className="grade-status">
          <span className="draft">Draft, not yet verified by you.</span>
          <button type="button" aria-describedby={textId} onClick={onAccept}>
            This suits my class
          </button>
        </div>
      )}
      {asking && (
        <Question
          text="Delete this comment? You cannot get it back. Comments already given stay as they are."
          yes="Delete comment"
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
