// One criterion and the whole class: a number key scores the student in focus and goes down to the next.
import { useEffect, useId, useRef, useState } from 'react';
import type { ScoreEntry, ScoreSheet } from '../../../../shared/contract/grading';
import type { Level } from '../../../../shared/grading/percent';
import { fullNames } from '../../../../shared/grading/full-names';
import { keyOfLevel, levelForKey } from '../../../../shared/grading/score-keys';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { useUndo } from '../people/useUndo';
import { headingOfCriterion, Levels, markOf, Marks, Note, pointsOf, RowComments } from './row-parts';
import type { CommentField, SheetStore } from './sheet-store';
import { stateOf } from './state-of';
import { useScoreKeys } from './useScoreKeys';

interface Props {
  /** With the students in the order they are shown. */
  sheet: ScoreSheet;
  comments: CommentField[];
  store: SheetStore;
  /** Null while names show. */
  hidden: boolean;
  locked: boolean;
  /** The student whose row is in focus. */
  studentId: string;
  /** The criterion, by its place. The number of criteria stands for the overall comments. */
  at: number;
  onGo(studentId: string, at: number): void;
}

const passedOver = ({ status }: ScoreEntry) => status === 'missing' || status === 'excused';

export function ByCriterion({ sheet, comments, store, hidden, locked, studentId, at, onGo }: Props) {
  const { criteria } = sheet.rubric;
  const { entries } = sheet;
  const criterion = criteria[at];
  const index = entries.findIndex((e) => e.student.id === studentId);
  const entry = entries[index]!;
  const bank = useQuery('comments:list', undefined, ['comment']).data ?? [];
  // The student for whom the bank or the note is open, so that neither goes on to another.
  const [picking, setPicking] = useState<string | null>(null);
  const [noting, setNoting] = useState<string | null>(null);
  const { error, run } = useAction();
  const undo = useUndo(run);
  // For an undo, which comes when she may have gone on to another criterion.
  const atNow = useRef(at);
  useEffect(() => {
    atNow.current = at;
  }, [at]);
  // What gets the focus once the screen is drawn: a row, or a comment.
  const [focus, setFocus] = useState<{ row: string } | { comment: string }>({ row: studentId });
  const screen = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    const target = 'row' in focus ? `[data-student="${focus.row}"]` : `[data-comment="${focus.comment}"]`;
    screen.current?.querySelector<HTMLElement>(target)?.focus();
  }, [focus]);

  const goTo = (id: string, column = at) => {
    onGo(id, column);
    setPicking(null);
    setNoting(null);
    setFocus({ row: id });
  };
  const toCriterion = (column: number) => goTo(studentId, Math.max(0, Math.min(column, criteria.length)));
  /** The next row down that is not marked missing or excused. The last one stays. */
  const down = () => entries.slice(index + 1).find((e) => !passedOver(e))?.student.id ?? studentId;

  const setLevel = (id: string, level: Level | null) =>
    store.change({ kind: 'level', studentId: id, criterionId: criterion!.id, levelId: level?.id ?? null });

  const write = (id: string) => {
    onGo(id, at);
    setPicking(null);
    setFocus({ comment: store.addComment(id, criterion?.id ?? null) });
  };
  const openBank = (id: string) => {
    onGo(id, at);
    setPicking(id);
  };

  useScoreKeys((event) => {
    const { key } = event;
    const letter = key.toLowerCase();
    if (key === 'ArrowUp') goTo(entries[Math.max(index - 1, 0)]!.student.id);
    else if (key === 'ArrowDown') goTo(down());
    else if (key === 'ArrowLeft') toCriterion(at - 1);
    else if (key === 'ArrowRight') toCriterion(at + 1);
    else if (key === 'Enter') {
      if (!event.repeat) goTo(event.shiftKey ? entries[Math.max(index - 1, 0)]!.student.id : down());
    } else if (letter === 'n' && !hidden) setNoting(studentId);
    else if (locked) return false;
    else {
      const level = criterion && levelForKey(criterion, key);
      const clears = criterion && (key === '0' || key === 'Backspace');
      // A key that is held down changes one thing only, and must not score the class.
      if (event.repeat && (level || clears || ['m', 'e', 'l'].includes(letter))) return true;
      if (level) {
        setLevel(studentId, level);
        goTo(down());
      } else if (clears) setLevel(studentId, null);
      else if (key === '/') openBank(studentId);
      else if (letter === 'c') write(studentId);
      else if (letter === 'm' || letter === 'e' || letter === 'l') markOf(store, entry, letter);
      else return false;
    }
    return true;
  });

  const nameOf = fullNames(entries.map((e) => e.student));
  const title = criterion ? headingOfCriterion(criterion) : 'Overall comments';

  return (
    <div className="grade-by-criterion" ref={screen}>
      <section className="grade-criterion-head" aria-labelledby={titleId}>
        <div className="grade-head">
          <div>
            <h2 id={titleId}>
              {title}
            </h2>
            <p className="help" role="status">
              {criterion ? `Criterion ${at + 1} of ${criteria.length}` : 'After the criteria'}
              {/* The focus stays on the row, so this is how a change of criterion is heard. */}
              <span className="read-out">: {title}</span>
            </p>
          </div>
          <div className="grade-buttons">
            <button type="button" disabled={at === 0} onClick={() => toCriterion(at - 1)}>
              Previous criterion <kbd>←</kbd>
            </button>
            <button type="button" disabled={at === criteria.length} onClick={() => toCriterion(at + 1)}>
              Next criterion <kbd>→</kbd>
            </button>
          </div>
        </div>
        {criterion && (
          <ul className="grade-level-list" aria-label="Levels">
            {criterion.levels.map((level) => (
              <li key={level.id}>
                <kbd>{keyOfLevel(criterion, level)}</kbd>
                <span className="grade-level-points">{pointsOf(level)}</span>
                <span>{level.description}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className="grade-rows">
        {entries.map((one) => {
          const { id } = one.student;
          const current = id === studentId;
          const name = hidden ? one.student.code : nameOf(one.student);
          const here = comments.filter(
            (c) =>
              c.studentId === id &&
              (criterion ? c.criterionId === criterion.id : !criteria.some((other) => other.id === c.criterionId)),
          );
          return (
            <div
              key={id}
              className="grade-score-row"
              role="group"
              aria-label={name}
              aria-current={current ? 'true' : undefined}
              data-student={id}
              tabIndex={-1}
              // Not for the focus that a click gives: the rows would move from under the pointer.
              onFocus={(event) => !current && event.target.matches(':focus-visible') && onGo(id, at)}
              // Anything pressed in the row, so that the next key is for this student. Before the button's own step,
              // which may go on to another row.
              onClickCapture={(event) => {
                if (current) return;
                onGo(id, at);
                setPicking(null);
                setNoting(null);
                // A button or a box keeps the focus it was given.
                if (!(event.target as Element).closest('button, textarea, form')) setFocus({ row: id });
              }}
            >
              <div className="grade-class-line">
                <div>
                  <h3>
                    <span aria-hidden="true">{current ? '▸ ' : ''}</span>
                    {name}
                  </h3>
                  <span className="grade-state">{stateOf(one)}</span>
                </div>
                {criterion && (
                  <Levels
                    criterion={criterion}
                    chosen={one.levels[criterion.id]}
                    disabled={locked}
                    onChoose={(level) => {
                      setLevel(id, level);
                      goTo(id);
                    }}
                  />
                )}
              </div>
              <RowComments
                store={store}
                entry={one}
                comments={here}
                criterionId={criterion?.id ?? null}
                label={criterion ? `Comment on ${criterion.name} for ${name}` : `Overall comment for ${name}`}
                bank={bank}
                classmates={hidden ? entries.filter((e) => e !== one).map((e) => e.student) : null}
                locked={locked}
                current={current}
                picking={picking === id}
                onWrite={() => write(id)}
                onBank={() => openBank(id)}
                onDone={() => goTo(id)}
              />
              {current && (
                <div className="grade-toggles">
                  <Marks store={store} entry={one} disabled={locked} onPointer={() => setFocus({ row: id })} />
                  {criterion && one.levels[criterion.id] && !locked && (
                    <button
                      type="button"
                      onClick={() => {
                        setLevel(id, null);
                        goTo(id);
                      }}
                    >
                      Clear <kbd>0</kbd>
                    </button>
                  )}
                  <button type="button" disabled={hidden} onClick={() => setNoting(id)}>
                    Note <kbd>N</kbd>
                  </button>
                </div>
              )}
              {noting === id && !hidden && (
                <Note
                  name={name}
                  studentId={id}
                  undo={undo}
                  onClose={() => {
                    setNoting(null);
                    setFocus({ row: id });
                  }}
                  onReopen={() => {
                    onGo(id, atNow.current);
                    setNoting(id);
                  }}
                />
              )}
            </div>
          );
        })}
      </div>
      {/* In sight wherever she is in the class. */}
      <div className="grade-undo">
        {undo.lines}
        <ErrorText text={error} />
      </div>
      <p className="help grade-keys">
        {locked
          ? '↑ ↓ student · ← → criterion · Enter next student · Shift Enter back'
          : 'Number keys score and go down · Enter skips · Shift Enter back · ↑ ↓ student · ← → criterion · / comment bank · C comment · M missing · E excused · L late · 0 clears'}
        {hidden ? ' · N note is off while names are hidden' : ' · N note'}
      </p>
    </div>
  );
}
