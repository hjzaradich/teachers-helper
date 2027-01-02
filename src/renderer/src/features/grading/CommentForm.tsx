// Adds or changes one entry of the comment bank. What is typed here is not kept through a lock.
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import type { BankComment } from '../../../../shared/contract/grading';
import { COMMENT_LIMITS } from '../../../../shared/grading/comment-text';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { onEscape } from '../../on-escape';
import { KindSelect, SuggestingField } from './CommentFields';
import { topicsOf, unitsOf } from './topics';

interface Props {
  /** Null for a new one. */
  comment: BankComment | null;
  bank: BankComment[];
  /** True while there is something here that leaving would lose. */
  onChanged(changed: boolean): void;
  onSaved(id: string): void;
  onCancel(): void;
}

export function CommentForm({ comment, bank, onChanged, onSaved, onCancel }: Props) {
  const [first] = useState(() => ({
    kind: comment?.kind ?? ('praise' as const),
    topic: comment?.topic ?? '',
    text: comment?.text ?? '',
    unit: comment?.unit ?? '',
  }));
  const [draft, setDraft] = useState(first);
  const [problem, setProblem] = useState<{ field: 'topic' | 'text'; text: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const form = useRef<HTMLFormElement>(null);
  const textId = useId();
  const problemId = useId();
  const changed = JSON.stringify(draft) !== JSON.stringify(first);

  useEffect(() => {
    onChanged(changed);
    return () => onChanged(false);
  }, [changed]);

  useEffect(() => {
    if (problem) form.current?.querySelector<HTMLElement>(`[data-field="${problem.field}"]`)?.focus();
  }, [problem]);

  const change = (next: Partial<typeof draft>) => {
    setProblem(null);
    setDraft({ ...draft, ...next });
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    // Saving a starter that she has not changed would take its draft mark away.
    if (comment && !changed) return onCancel();
    if (!draft.topic.trim()) return setProblem({ field: 'topic', text: 'Give the comment a topic.' });
    if (!draft.text.trim()) return setProblem({ field: 'text', text: 'Write the comment.' });
    void run(async () => {
      const { id } = await invoke('comments:save', { id: comment?.id ?? null, ...draft });
      onSaved(id);
    });
  };

  const cancel = () => (changed ? setAsking(true) : onCancel());

  return (
    <form
      className="grade-comment-form"
      ref={form}
      aria-label={comment ? 'Edit comment' : 'New comment'}
      onSubmit={save}
      onKeyDown={onEscape(cancel)}
    >
      <div className="grade-line">
        <KindSelect value={draft.kind} onChange={(kind) => change({ kind })} />
        <div className="grade-wide">
          <SuggestingField
            label="Topic"
            value={draft.topic}
            suggestions={topicsOf(bank)}
            errorId={problem?.field === 'topic' ? problemId : undefined}
            autoFocus
            onChange={(topic) => change({ topic })}
          />
        </div>
      </div>
      <div className="field">
        <label htmlFor={textId}>Comment</label>
        <textarea
          id={textId}
          spellCheck
          rows={2}
          maxLength={COMMENT_LIMITS.text}
          value={draft.text}
          data-field="text"
          aria-invalid={problem?.field === 'text'}
          aria-describedby={problem?.field === 'text' ? `${textId}-help ${problemId}` : `${textId}-help`}
          onChange={(event) => change({ text: event.target.value })}
        />
        <p className="help" id={`${textId}-help`}>
          Write {'{name}'} where the student’s name goes.
        </p>
      </div>
      <SuggestingField label="Unit" value={draft.unit} suggestions={unitsOf(bank)} onChange={(unit) => change({ unit })} />
      <ErrorText text={problem?.text ?? null} id={problemId} />
      <ErrorText text={error} />
      {asking && (
        <Question
          text={
            comment ? 'Discard your changes? The comment stays as it was.' : 'Discard this comment? What you typed is lost.'
          }
          yes="Discard"
          no="Keep typing"
          onYes={onCancel}
          onNo={() => {
            setAsking(false);
            form.current?.querySelector<HTMLElement>('textarea')?.focus();
          }}
        />
      )}
      <div className="actions">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save
        </button>
      </div>
    </form>
  );
}
