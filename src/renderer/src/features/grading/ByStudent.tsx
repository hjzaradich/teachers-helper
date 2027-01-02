// One student and the whole rubric.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { ScoreEntry, ScoreSheet } from '../../../../shared/contract/grading';
import type { Level } from '../../../../shared/grading/percent';
import { levelForKey } from '../../../../shared/grading/score-keys';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { useUndo } from '../people/useUndo';
import { headingOfCriterion, Levels, markOf, Marks, Note, RowComments, type Classmates } from './row-parts';
import type { CommentField, SheetStore } from './sheet-store';
import { useScoreKeys } from './useScoreKeys';

interface Props {
  sheet: ScoreSheet;
  entry: ScoreEntry;
  /** The student's name as it is shown. */
  name: string;
  /** The comments of this student. */
  comments: CommentField[];
  store: SheetStore;
  classmates: Classmates;
  locked: boolean;
  /** The criterion in focus, by its place. The number of criteria stands for the overall comments. */
  at: number;
  onAt(at: number): void;
  /** To the next student, or with -1 the one before. */
  onStep(by: 1 | -1): void;
}

/** Keyed by the student, so that nothing that is open goes on to the next one. */
export function ByStudent({ sheet, entry, name, comments, store, classmates, locked, at, onAt, onStep }: Props) {
  const { criteria } = sheet.rubric;
  const { student } = entry;
  const bank = useQuery('comments:list', undefined, ['comment']).data ?? [];
  const [picking, setPicking] = useState(false);
  const [noting, setNoting] = useState(false);
  const { error, run } = useAction();
  const undo = useUndo(run);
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
  // A note names the student in its heading.
  const takeNote = () => !classmates && setNoting(true);

  useScoreKeys((event) => {
    const { key } = event;
    const letter = key.toLowerCase();
    if (key === 'ArrowUp') goTo(Math.max(at - 1, 0));
    else if (key === 'ArrowDown') goTo(Math.min(at + 1, criteria.length));
    else if (key === 'Enter') {
      if (!event.repeat) onStep(event.shiftKey ? -1 : 1);
    } else if (letter === 'n' && !classmates) takeNote();
    else if (locked) return false;
    else {
      const criterion = criteria[at];
      const level = criterion && levelForKey(criterion, key);
      const clears = criterion && (key === '0' || key === 'Backspace');
      // A key that is held down changes one thing only.
      if (event.repeat && (level || clears || ['m', 'e', 'l'].includes(letter))) return true;
      if (level) choose(at, level);
      else if (clears) choose(at, null);
      else if (key === '/') openBank(at);
      else if (letter === 'c') write(at);
      else if (letter === 'm' || letter === 'e' || letter === 'l') markOf(store, entry, letter);
      else return false;
    }
    return true;
  });

  const row = (index: number, heading: string, children: ReactNode, commentLabel: string) => {
    const current = index === at;
    // The last row also has what was said about a criterion that is no longer in the rubric.
    const here = comments.filter((c) =>
      index < criteria.length ? c.criterionId === criteria[index]!.id : !criteria.some(({ id }) => id === c.criterionId),
    );
    return (
      <Row
        key={criterionIdAt(index) ?? 'overall'}
        index={index}
        current={current}
        onAt={onAt}
        onPress={() => {
          // The bank stays with the row it was opened in.
          setPicking(false);
          onAt(index);
        }}
      >
        {(headingId) => (
          <>
            <h3 id={headingId}>
              <span aria-hidden="true">{current ? '▸ ' : ''}</span>
              {heading}
            </h3>
            {children}
            <RowComments
              store={store}
              entry={entry}
              comments={here}
              criterionId={criterionIdAt(index)}
              label={commentLabel}
              bank={bank}
              classmates={classmates}
              locked={locked}
              current={current}
              picking={picking}
              onWrite={() => write(index)}
              onBank={() => openBank(index)}
              onDone={() => {
                setPicking(false);
                goTo(index);
              }}
            />
          </>
        )}
      </Row>
    );
  };

  return (
    <div className="grade-student" ref={screen}>
      <div className="grade-toggles">
        <Marks store={store} entry={entry} disabled={locked} onPointer={() => setFocus({ row: at })} />
        <button type="button" disabled={classmates !== null} onClick={takeNote}>
          Note <kbd>N</kbd>
        </button>
      </div>
      {noting && !classmates && (
        <Note
          name={name}
          studentId={student.id}
          undo={undo}
          onClose={() => {
            setNoting(false);
            setFocus({ row: at });
          }}
          onReopen={() => setNoting(true)}
        />
      )}
      {undo.lines}
      <ErrorText text={error} />
      {criteria.map((criterion, i) =>
        row(
          i,
          headingOfCriterion(criterion),
          <Levels
            criterion={criterion}
            chosen={entry.levels[criterion.id]}
            disabled={locked}
            onChoose={(level) => choose(i, level)}
          />,
          `Comment on ${criterion.name}`,
        ),
      )}
      {row(criteria.length, 'Overall comments', null, 'Overall comment')}
      <p className="help grade-keys">
        {locked
          ? '↑ ↓ criterion · Enter next student · Shift Enter back'
          : 'Number keys choose a level · ↑ ↓ criterion · Enter next student · Shift Enter back · / comment bank · C comment · M missing · E excused · L late · 0 clears'}
        {classmates ? ' · N note is off while names are hidden' : ' · N note'}
      </p>
    </div>
  );
}

interface RowProps {
  index: number;
  current: boolean;
  onAt(at: number): void;
  /** Something in a row that is not the current one was pressed. */
  onPress(): void;
  children(headingId: string): ReactNode;
}

function Row({ index, current, onAt, onPress, children }: RowProps) {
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
      // Anything pressed in the row, so that the next key is for this one. Before the button's own step, which
      // may go on to another row.
      onClickCapture={() => !current && onPress()}
    >
      {children(headingId)}
    </div>
  );
}
