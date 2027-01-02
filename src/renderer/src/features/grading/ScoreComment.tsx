// One comment a student was given, to change where it stands.
import { useId, useRef, useState } from 'react';
import type { BankComment } from '../../../../shared/contract/grading';
import { COMMENT_LIMITS, retype, takeNameOut, withheld, type Named } from '../../../../shared/grading/comment-text';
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
  student: Named;
  /** While names are hidden, whose else it may hold. Null while they show. */
  classmates: Named[] | null;
  /** Then it is text, and not a box. */
  locked: boolean;
  /** Puts the focus back on the row the comment is in. */
  onDone(): void;
}

export function ScoreComment({ comment, label, bank, store, student, classmates, locked, onDone }: Props) {
  // While names are hidden: what she has typed since she came into the box, and the comment as it was then.
  const [draft, setDraft] = useState<{ from: string; typed: string } | null>(null);
  const [asking, setAsking] = useState(false);
  const [toBank, setToBank] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const textId = useId();
  const afterPointer = useAfterPointer();

  const hidden = classmates !== null;
  const typed = hidden ? draft : null;
  // Not while she is typing: a few letters of a word may make a name, and the box must not go from under her.
  const why = classmates && !typed ? withheld(comment.text, student, classmates) : null;
  const shown = typed?.typed ?? (hidden ? takeNameOut(comment.text, student) : comment.text);

  const write = (value: string) => {
    if (!hidden) return store.type(comment.key, value);
    const from = typed?.from ?? comment.text;
    setDraft({ from, typed: value });
    store.type(comment.key, retype(from, value, student).slice(0, COMMENT_LIMITS.text));
  };

  const remove = () => {
    store.deleteComment(comment.key);
    onDone();
  };

  return (
    <div className="grade-given">
      {locked || why ? (
        <p id={textId} className="grade-given-text" data-comment={comment.key} tabIndex={-1}>
          <span className="grade-sr">{label}: </span>
          {why ?? shown}
        </p>
      ) : (
        <>
          <label className="grade-sr" htmlFor={textId}>
            {label}
          </label>
          <textarea
            id={textId}
            data-comment={comment.key}
            rows={1}
            // The name is longer or shorter than what stands for it.
            maxLength={COMMENT_LIMITS.text - (comment.text.length - shown.length)}
            placeholder="Write a comment"
            value={shown}
            onChange={(event) => write(event.target.value)}
            onBlur={(event) => {
              const field = event.target;
              setDraft(null);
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
        </>
      )}
      <ErrorText text={comment.error && `This comment is not saved yet. ${comment.error}`} />
      <div className="grade-given-buttons">
        {comment.id && comment.text.trim() && !why && (
          <button type="button" aria-describedby={textId} onClick={() => setToBank(true)}>
            Save to the bank
          </button>
        )}
        {!locked && (
          <button
            type="button"
            ref={deleteButton}
            aria-describedby={textId}
            onClick={() => (comment.text.trim() ? setAsking(true) : remove())}
          >
            Delete
          </button>
        )}
      </div>
      {asking && !locked && (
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
          hidden={hidden}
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
