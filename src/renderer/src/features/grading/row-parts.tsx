// What a row of either way of scoring is made of: levels, marks, comments and the note.
import { useEffect, useId, useRef } from 'react';
import type { BankComment, ScoreEntry } from '../../../../shared/contract/grading';
import { COMMENT_LIMITS, fillName, takeNameOut, withheld, type Named } from '../../../../shared/grading/comment-text';
import type { Criterion, Level } from '../../../../shared/grading/percent';
import { keyOfLevel } from '../../../../shared/grading/score-keys';
import { onEscape } from '../../on-escape';
import { NoteForm } from '../people/NoteForm';
import type { useUndo } from '../people/useUndo';
import { CommentPicker } from './CommentPicker';
import { ScoreComment } from './ScoreComment';
import type { CommentField, SheetStore } from './sheet-store';

/** While names are hidden, the classmates whose names a comment may hold. Null while they show. */
export type Classmates = Named[] | null;

export const pointsOf = ({ points }: Level) => `${points} ${points === 1 ? 'point' : 'points'}`;

export const headingOfCriterion = ({ name, weight }: Criterion) => (weight === 1 ? name : `${name} (weight ${weight})`);

interface LevelsProps {
  criterion: Criterion;
  chosen: string | undefined;
  disabled: boolean;
  onChoose(level: Level): void;
}

export function Levels({ criterion, chosen, disabled, onChoose }: LevelsProps) {
  return (
    <div className="grade-choices">
      {criterion.levels.map((level) => {
        const key = keyOfLevel(criterion, level);
        return (
          <button
            key={level.id}
            type="button"
            disabled={disabled}
            aria-pressed={level.id === chosen}
            aria-label={key ? `${pointsOf(level)}, key ${key}` : pointsOf(level)}
            title={level.description}
            onClick={() => onChoose(level)}
          >
            <span className="grade-choice-key">
              <kbd>{key}</kbd>
              {key !== String(level.points) && <span> {level.points} pts</span>}
            </span>
            <span className="grade-choice-about">{level.description}</span>
          </button>
        );
      })}
    </div>
  );
}

export function markOf(store: SheetStore, { student, status, late }: ScoreEntry, key: 'm' | 'e' | 'l'): void {
  if (key === 'l') return store.change({ kind: 'late', studentId: student.id, late: !late });
  const mark = key === 'm' ? 'missing' : 'excused';
  store.change({ kind: 'status', studentId: student.id, status: status === mark ? 'open' : mark });
}

interface MarksProps {
  store: SheetStore;
  entry: ScoreEntry;
  disabled: boolean;
  /** After a click with the pointer, Enter is for the next student again, not for the button. */
  onPointer(): void;
}

export function Marks({ store, entry, disabled, onPointer }: MarksProps) {
  const marks = [
    { label: 'Missing', key: 'm', on: entry.status === 'missing' },
    { label: 'Excused', key: 'e', on: entry.status === 'excused' },
    { label: 'Late', key: 'l', on: entry.late },
  ] as const;
  return marks.map(({ label, key, on }) => (
    <button
      key={label}
      type="button"
      disabled={disabled}
      aria-pressed={on}
      onClick={(event) => {
        markOf(store, entry, key);
        if (event.detail > 0) onPointer();
      }}
    >
      {label} <kbd>{key.toUpperCase()}</kbd>
    </button>
  ));
}

interface RowCommentsProps {
  store: SheetStore;
  entry: ScoreEntry;
  /** Those of this student in this row. */
  comments: CommentField[];
  criterionId: string | null;
  label: string;
  bank: BankComment[];
  classmates: Classmates;
  locked: boolean;
  current: boolean;
  picking: boolean;
  onWrite(): void;
  onBank(): void;
  /** Closes the bank and puts the focus back on the row. */
  onDone(): void;
}

export function RowComments(props: RowCommentsProps) {
  const { store, entry, criterionId, label, bank, classmates, locked, current, picking, onDone } = props;
  const { student } = entry;
  const show = (text: string) =>
    classmates ? (withheld(text, student, classmates) ?? takeNameOut(text, student)) : fillName(text, student);
  return (
    <>
      {props.comments
        .filter((comment) => !locked || comment.text.trim())
        .map((comment) => (
          <ScoreComment
            key={comment.key}
            comment={comment}
            label={label}
            bank={bank}
            store={store}
            student={student}
            classmates={classmates}
            locked={locked}
            onDone={onDone}
          />
        ))}
      {current && !locked && !picking && (
        <div className="grade-buttons">
          <button type="button" onClick={props.onWrite}>
            Write a comment <kbd>C</kbd>
          </button>
          <button type="button" onClick={props.onBank}>
            Comment bank <kbd>/</kbd>
          </button>
        </div>
      )}
      {current && !locked && picking && (
        <CommentPicker
          bank={bank}
          show={show}
          label={`${label} from the bank`}
          onChoose={(chosen) => {
            const text = fillName(chosen.text, student).slice(0, COMMENT_LIMITS.text);
            store.addComment(student.id, criterionId, { commentId: chosen.id, text });
            onDone();
          }}
          onClose={onDone}
        />
      )}
    </>
  );
}

interface NoteProps {
  name: string;
  studentId: string;
  undo: ReturnType<typeof useUndo>;
  onClose(): void;
  /** Opens it again, after an undo. */
  onReopen(): void;
}

/** Where a note about the student is written. */
export function Note({ name, studentId, undo, onClose, onReopen }: NoteProps) {
  const headingId = useId();
  const area = useRef<HTMLElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // The form may have put the focus in a field of its own.
    if (!area.current?.contains(document.activeElement)) close.current?.focus();
  }, []);
  return (
    <section className="grade-note" ref={area} aria-labelledby={headingId} data-own-keys onKeyDown={onEscape(onClose)}>
      <h3 id={headingId}>Note about {name}</h3>
      <NoteForm
        key={undo.formKey}
        studentId={studentId}
        source="grading"
        onDone={onClose}
        onSaved={(note) => undo.offerNote(note, onReopen)}
      />
      <button type="button" ref={close} onClick={onClose}>
        Close
      </button>
    </section>
  );
}
