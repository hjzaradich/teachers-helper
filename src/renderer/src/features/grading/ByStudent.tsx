// One student and the whole rubric.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ScoreEntry, ScoreSheet } from '../../../../shared/contract/grading';
import { COMMENT_LIMITS, fillName } from '../../../../shared/grading/comment-text';
import type { Criterion, Level } from '../../../../shared/grading/percent';
import { keyOfLevel, levelForKey } from '../../../../shared/grading/score-keys';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { NoteForm } from '../people/NoteForm';
import { CommentPicker } from './CommentPicker';
import { ScoreComment } from './ScoreComment';
import type { CommentField, SheetStore } from './sheet-store';
import { useScoreKeys } from './useScoreKeys';

interface Props {
  sheet: ScoreSheet;
  entry: ScoreEntry;
  /** The comments of this student. */
  comments: CommentField[];
  store: SheetStore;
  /** The criterion in focus, by its place. The number of criteria stands for the overall comments. */
  at: number;
  onAt(at: number): void;
  /** To the next student, or with -1 the one before. */
  onStep(by: 1 | -1): void;
}

/** Keyed by the student, so that nothing that is open goes on to the next one. */
export function ByStudent({ sheet, entry, comments, store, at, onAt, onStep }: Props) {
  const { criteria } = sheet.rubric;
  const { student } = entry;
  const bank = useQuery('comments:list', undefined, ['comment']).data ?? [];
  const [picking, setPicking] = useState(false);
  const [noting, setNoting] = useState(false);
  // What gets the focus once the screen is drawn: a row, or a comment.
  const [focus, setFocus] = useState<{ row: number } | { comment: string }>({ row: at });
  const screen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const target = 'row' in focus ? `[data-row="${focus.row}"]` : `[data-comment="${focus.comment}"]`;
    screen.current?.querySelector<HTMLElement>(target)?.focus();
  }, [focus]);

  const goTo = (row: number) => {
    onAt(row);
    setFocus({ row });
  };

  const choose = (row: number, level: Level | null) => {
    const criterionId = criteria[row]!.id;
    store.change({ kind: 'level', studentId: student.id, criterionId, levelId: level?.id ?? null });
    goTo(level ? Math.min(row + 1, criteria.length - 1) : row);
  };

  const mark = (status: 'missing' | 'excused') =>
    store.change({ kind: 'status', studentId: student.id, status: entry.status === status ? 'open' : status });
  const late = () => store.change({ kind: 'late', studentId: student.id, late: !entry.late });
  const criterionIdAt = (row: number) => criteria[row]?.id ?? null;
  const write = (row: number) => {
    onAt(row);
    setPicking(false);
    setFocus({ comment: store.addComment(student.id, criterionIdAt(row)) });
  };
  // The bank takes the focus itself.
  const openBank = (row: number) => {
    onAt(row);
    setPicking(true);
  };

  useScoreKeys((event) => {
    const { key } = event;
    const criterion = criteria[at];
    const level = criterion && levelForKey(criterion, key);
    if (level) choose(at, level);
    else if (criterion && (key === '0' || key === 'Backspace')) choose(at, null);
    else if (key === 'ArrowUp') goTo(Math.max(at - 1, 0));
    else if (key === 'ArrowDown') goTo(Math.min(at + 1, criteria.length));
    else if (key === 'Enter') {
      if (!event.repeat) onStep(event.shiftKey ? -1 : 1);
    } else if (key === '/') openBank(at);
    else if (key.toLowerCase() === 'c') write(at);
    else if (key.toLowerCase() === 'n') setNoting(true);
    else if (key.toLowerCase() === 'm') mark('missing');
    else if (key.toLowerCase() === 'e') mark('excused');
    else if (key.toLowerCase() === 'l') late();
    else return false;
    return true;
  });

  const row = (index: number, name: string, children: ReactNode, commentLabel: string) => {
    const current = index === at;
    // The last row also has what was said about a criterion that is no longer in the rubric.
    const here = comments.filter((c) =>
      index < criteria.length ? c.criterionId === criteria[index]!.id : !criteria.some(({ id }) => id === c.criterionId),
    );
    return (
      <Row key={criterionIdAt(index) ?? 'overall'} index={index} current={current} onAt={onAt}>
        {(headingId) => (
          <>
            <h3 id={headingId}>
              <span aria-hidden="true">{current ? '▸ ' : ''}</span>
              {name}
            </h3>
            {children}
            {here.map((comment) => (
              <ScoreComment
                key={comment.key}
                comment={comment}
                label={commentLabel}
                bank={bank}
                store={store}
                onDone={() => goTo(index)}
              />
            ))}
            {current && !picking && (
              <div className="grade-buttons">
                <button type="button" onClick={() => write(index)}>
                  Write a comment <kbd>C</kbd>
                </button>
                <button type="button" onClick={() => openBank(index)}>
                  Comment bank <kbd>/</kbd>
                </button>
              </div>
            )}
            {current && picking && (
              <CommentPicker
                bank={bank}
                student={student}
                label={`${commentLabel} from the bank`}
                onChoose={(chosen) => {
                  const text = fillName(chosen.text, student).slice(0, COMMENT_LIMITS.text);
                  store.addComment(student.id, criterionIdAt(index), { commentId: chosen.id, text });
                  setPicking(false);
                  goTo(index);
                }}
                onClose={() => {
                  setPicking(false);
                  goTo(index);
                }}
              />
            )}
          </>
        )}
      </Row>
    );
  };

  const toggles = [
    { label: 'Missing', key: 'M', on: entry.status === 'missing', press: () => mark('missing') },
    { label: 'Excused', key: 'E', on: entry.status === 'excused', press: () => mark('excused') },
    { label: 'Late', key: 'L', on: entry.late, press: late },
  ];

  return (
    <div className="grade-student" ref={screen}>
      <div className="grade-toggles">
        {toggles.map(({ label, key, on, press }) => (
          <button
            key={label}
            type="button"
            aria-pressed={on}
            onClick={(event) => {
              press();
              // After a click with the pointer, Enter is for the next student again, not for this button.
              if (event.detail > 0) setFocus({ row: at });
            }}
          >
            {label} <kbd>{key}</kbd>
          </button>
        ))}
        <button type="button" onClick={() => setNoting(true)}>
          Note <kbd>N</kbd>
        </button>
      </div>
      {noting && (
        <Note
          name={student.name}
          studentId={student.id}
          onClose={() => {
            setNoting(false);
            setFocus({ row: at });
          }}
        />
      )}
      {criteria.map((criterion, i) =>
        row(
          i,
          criterion.weight === 1 ? criterion.name : `${criterion.name} (weight ${criterion.weight})`,
          <Levels criterion={criterion} chosen={entry.levels[criterion.id]} onChoose={(level) => choose(i, level)} />,
          `Comment on ${criterion.name}`,
        ),
      )}
      {row(criteria.length, 'Overall comments', null, 'Overall comment')}
      <p className="help grade-keys">
        Number keys choose a level · ↑ ↓ criterion · Enter next student · Shift Enter back · / comment bank · C comment · N note
        · M missing · E excused · L late · 0 clears
      </p>
    </div>
  );
}

interface RowProps {
  index: number;
  current: boolean;
  onAt(at: number): void;
  children(headingId: string): ReactNode;
}

function Row({ index, current, onAt, children }: RowProps) {
  const headingId = useId();
  return (
    <div
      className="grade-score-row"
      role="group"
      aria-labelledby={headingId}
      aria-current={current ? 'true' : undefined}
      data-row={index}
      tabIndex={-1}
      // Not for the focus that a click gives: the rows would move from under the pointer before the click is done.
      onFocus={(event) => event.target.matches(':focus-visible') && onAt(index)}
      onClick={(event) => {
        if (!(event.target as Element).closest('button, form, [role="listbox"]')) onAt(index);
      }}
    >
      {children(headingId)}
    </div>
  );
}

interface LevelsProps {
  criterion: Criterion;
  chosen: string | undefined;
  onChoose(level: Level): void;
}

function Levels({ criterion, chosen, onChoose }: LevelsProps) {
  return (
    <div className="grade-choices">
      {criterion.levels.map((level) => {
        const key = keyOfLevel(criterion, level);
        const points = `${level.points} ${level.points === 1 ? 'point' : 'points'}`;
        return (
          <button
            key={level.id}
            type="button"
            aria-pressed={level.id === chosen}
            aria-label={key ? `${points}, key ${key}` : points}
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

/** Where a note about the student is written. */
function Note({ name, studentId, onClose }: { name: string; studentId: string; onClose(): void }) {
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
      <NoteForm studentId={studentId} source="grading" onDone={onClose} />
      <button type="button" ref={close} onClick={onClose}>
        Close
      </button>
    </section>
  );
}
