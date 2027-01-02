// One comment a student was given, to change where it stands.
import { useId, useRef, useState } from 'react';
import type { BankComment } from '../../../../shared/contract/grading';
import { COMMENT_LIMITS } from '../../../../shared/grading/comment-text';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { SaveToBank } from './SaveToBank';
import type { CommentField, SheetStore } from './sheet-store';
import { useAfterPointer } from './useAfterPointer';

interface Props {
  comment: CommentField;
  label: string;
  bank: BankComment[];
  store: SheetStore;
  /** Puts the focus back on the row the comment is in. */
  onDone(): void;
}

export function ScoreComment({ comment, label, bank, store, onDone }: Props) {
  const [asking, setAsking] = useState(false);
  const [toBank, setToBank] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const textId = useId();
  const afterPointer = useAfterPointer();

  const remove = () => {
    store.deleteComment(comment.key);
    onDone();
  };

  return (
    <div className="grade-given">
      <label className="grade-sr" htmlFor={textId}>
        {label}
      </label>
      <textarea
        id={textId}
        data-comment={comment.key}
        rows={1}
        maxLength={COMMENT_LIMITS.text}
        placeholder="Write a comment"
        value={comment.text}
        onChange={(event) => store.type(comment.key, event.target.value)}
        onBlur={(event) => {
          const field = event.target;
          // Not when only the window is left, or she is back in it. And an empty box that went away at once
          // would move what she is clicking.
          afterPointer(() => {
            if (document.activeElement !== field) store.leaveComment(comment.key);
          });
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
          event.preventDefault();
          onDone();
        }}
      />
      <ErrorText text={comment.error && `This comment is not saved yet. ${comment.error}`} />
      <div className="grade-given-buttons">
        {comment.id && comment.text.trim() && (
          <button type="button" aria-describedby={textId} onClick={() => setToBank(true)}>
            Save to the bank
          </button>
        )}
        <button
          type="button"
          ref={deleteButton}
          aria-describedby={textId}
          onClick={() => (comment.text.trim() ? setAsking(true) : remove())}
        >
          Delete
        </button>
      </div>
      {asking && (
        <Question
          text="Delete this comment? You cannot get it back."
          yes="Delete comment"
          no="Keep it"
          onYes={remove}
          onNo={() => {
            setAsking(false);
            deleteButton.current?.focus();
          }}
        />
      )}
      {toBank && comment.id && (
        <SaveToBank
          useId={comment.id}
          bank={bank}
          kind={comment.kind ?? undefined}
          topic={comment.topic ?? undefined}
          onSaved={() => {
            setToBank(false);
            onDone();
          }}
          onCancel={() => setToBank(false)}
        />
      )}
    </div>
  );
}
