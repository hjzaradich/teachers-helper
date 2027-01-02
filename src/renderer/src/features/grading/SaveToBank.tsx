// The small form behind "Save to the bank" beside a comment that was given.
import { useId, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { BankComment } from '../../../../shared/contract/grading';
import { NAMES_CLASSMATE } from '../../../../shared/grading/comment-text';
import type { CommentKind } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { onEscape } from '../../on-escape';
import { KindSelect, SuggestingField } from './CommentFields';
import { topicsOf } from './topics';

interface Props {
  useId: string;
  /** For the topics to suggest. */
  bank: BankComment[];
  /** Names are hidden, so a refusal must not say one. */
  hidden: boolean;
  /** What to start with, from the comment if it came from the bank. */
  kind?: CommentKind;
  topic?: string;
  onSaved(): void;
  /** Also on Escape, after the focus is back where it was. */
  onCancel(): void;
}

export function SaveToBank({ useId: commentUseId, bank, hidden, kind = 'praise', topic = '', onSaved, onCancel }: Props) {
  const [chosen, setChosen] = useState({ kind, topic });
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  const [missing, setMissing] = useState(false);
  const { error, run } = useAction();
  const problemId = useId();

  const cancel = () => {
    opener?.focus();
    onCancel();
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    setMissing(!chosen.topic.trim());
    if (!chosen.topic.trim()) return;
    void run(async () => {
      await invoke('comments:fromUse', { useId: commentUseId, ...chosen });
      onSaved();
    });
  };

  // Number and letter keys pressed here are not for the screen around the form.
  const onKeyDown = (event: KeyboardEvent) => {
    onEscape(cancel)(event);
    if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
  };

  return (
    <form className="grade-comment-form" aria-label="Save to the bank" onSubmit={save} onKeyDown={onKeyDown}>
      <div className="grade-line">
        <KindSelect value={chosen.kind} onChange={(kind) => setChosen({ ...chosen, kind })} />
        <div className="grade-wide">
          <SuggestingField
            label="Topic"
            value={chosen.topic}
            suggestions={topicsOf(bank)}
            errorId={missing ? problemId : undefined}
            autoFocus
            onChange={(topic) => setChosen({ ...chosen, topic })}
          />
        </div>
      </div>
      <ErrorText text={missing ? 'Give the comment a topic.' : null} id={problemId} />
      <ErrorText text={hidden && error?.startsWith('This comment also names') ? NAMES_CLASSMATE : error} />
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
