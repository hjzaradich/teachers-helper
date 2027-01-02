// The screen for scoring one class on one assignment: the roster, and beside it a way of scoring.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import type { ScoreEntry } from '../../../../shared/contract/grading';
import { fullNames } from '../../../../shared/grading/full-names';
import { shuffled } from '../../../../shared/grading/shuffle';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { ByCriterion } from './ByCriterion';
import { ByStudent } from './ByStudent';
import { FinalPanel } from './FinalPanel';
import { calledBy, setNamesHidden, useNamesHidden } from './hidden-names';
import { stateOf } from './state-of';
import { useSheet } from './useSheet';

const WAYS = { student: 'By student', criterion: 'By criterion' };

type Way = keyof typeof WAYS;

interface Place {
  studentId: string;
  /** Null for the overall comments. */
  criterionId: string | null;
}

// Where she was on each sheet and which way she was scoring, until the app quits. Ids only: a lock leaves
// nothing else in the window.
const places = new Map<string, Place & { way: Way }>();

export function Scoring() {
  const { assignmentId = '', classId = '' } = useParams();
  return <Sheet key={`${assignmentId}/${classId}`} assignmentId={assignmentId} classId={classId} />;
}

const firstToScore = (entries: ScoreEntry[]) => entries.find((e) => e.status === 'open') ?? entries[0];

function Sheet({ assignmentId, classId }: { assignmentId: string; classId: string }) {
  const { store, view } = useSheet(assignmentId, classId);
  const { sheet, locked } = view;
  const key = `${assignmentId}/${classId}`;
  const [place, setPlace] = useState<Place | null>(() => places.get(key) ?? null);
  const [way, setWay] = useState<Way>(() => places.get(key)?.way ?? 'student');
  // Goes up when she is taken somewhere by a control outside the view, which then starts again and takes the focus.
  const [visit, setVisit] = useState(0);
  const hidden = useNamesHidden();
  const { pathname } = useLocation();

  /** In the order they are shown. */
  const entries = useMemo(() => {
    const all = sheet?.entries ?? [];
    if (!hidden) return all;
    return shuffled(all.map((entry) => ({ id: entry.student.id, entry })), assignmentId).map((one) => one.entry);
  }, [sheet, hidden, assignmentId]);

  const entry = entries.find((e) => e.student.id === place?.studentId) ?? firstToScore(entries);
  const criteria = sheet?.rubric.criteria ?? [];
  const found = place?.criterionId === null ? criteria.length : criteria.findIndex((c) => c.id === place?.criterionId);
  const at = Math.max(found, 0);

  const go = (studentId: string, row: number) => setPlace({ studentId, criterionId: criteria[row]?.id ?? null });
  const visitTo = (studentId: string, row: number) => {
    go(studentId, row);
    setVisit((n) => n + 1);
  };
  /** To where this student is not yet scored. */
  const visitOpen = (studentId: string) => {
    const levels = entries.find((e) => e.student.id === studentId)?.levels ?? {};
    visitTo(studentId, Math.max(0, criteria.findIndex((c) => !levels[c.id])));
  };
  const nameOf = useMemo(() => fullNames(entries.map((e) => e.student)), [entries]);
  const who = (studentId: string) => {
    const student = entries.find((e) => e.student.id === studentId)?.student;
    return calledBy(student && { ...student, name: nameOf(student) });
  };

  // Who she starts on is fixed as soon as the sheet is there: a mark would otherwise change who is first to score.
  if (entry && entry.student.id !== place?.studentId) go(entry.student.id, at);

  useEffect(() => {
    if (place) places.set(key, { ...place, way });
  }, [key, place, way]);

  const number = entry ? entries.indexOf(entry) : -1;

  return (
    <main className="screen grade-scoring">
      <p className="back">
        <Link to="/grading">Back to assignments</Link>
      </p>
      {sheet ? (
        <>
          <div className="grade-head">
            <div>
              <h1>{sheet.title}</h1>
              <p className="help">
                {sheet.className}
                {entry && ` · Student ${number + 1} of ${entries.length}`}
              </p>
            </div>
            <div className="grade-head-links">
              <Link to={`/grading/${assignmentId}/${classId}/came-up`}>What came up</Link>
              <Link to={`/grading/rubrics/${sheet.rubric.id}`} state={{ back: pathname }}>
                Edit rubric
              </Link>
            </div>
          </div>
          {sheet.practice && <PracticeNote />}
          {entry && (
            <>
              <div className="grade-ways">
                <div role="group" aria-label="Way of scoring" className="grade-toggles">
                  {(Object.keys(WAYS) as Way[]).map((one) => (
                    <button
                      key={one}
                      type="button"
                      aria-pressed={way === one}
                      onClick={() => {
                        setWay(one);
                        setVisit((n) => n + 1);
                      }}
                    >
                      {WAYS[one]}
                    </button>
                  ))}
                </div>
                <div className="grade-toggles">
                  <button
                    type="button"
                    aria-pressed={hidden}
                    // The focus leaves the button, so that a later Enter does not show the names again.
                    onClick={() => {
                      setNamesHidden(!hidden);
                      setVisit((n) => n + 1);
                    }}
                  >
                    Hide names
                  </button>
                </div>
              </div>
              <FinalPanel
                assignmentId={assignmentId}
                classId={classId}
                entries={entries}
                final={sheet.final}
                store={store}
                who={who}
                onGo={visitOpen}
              />
            </>
          )}
          {view.failed.map((failure) => (
            <div key={failure.key} className="grade-failure">
              <ErrorText text={failure.say(who(failure.studentId))} />
              <button type="button" onClick={() => store.dismiss(failure.key)}>
                Dismiss
              </button>
            </div>
          ))}
          <ErrorText text={view.loadError} />
          {!entry ? (
            <p className="help">No students are in this class.</p>
          ) : way === 'criterion' ? (
            <ByCriterion
              key={visit}
              sheet={{ ...sheet, entries }}
              comments={view.comments}
              store={store}
              hidden={hidden}
              locked={locked}
              studentId={entry.student.id}
              at={at}
              onGo={go}
            />
          ) : (
            <div className="grade-columns">
              <Roster entries={entries} current={entry.student.id} who={who} onChoose={(id) => visitTo(id, 0)} />
              <section aria-label={who(entry.student.id)}>
                <h2>{who(entry.student.id)}</h2>
                <p className="help" role="status">
                  {stateOf(entry)}
                  {entry.percent !== null && ` · ${entry.percent}%`}
                </p>
                <ByStudent
                  key={`${entry.student.id}/${visit}`}
                  sheet={sheet}
                  entry={entry}
                  name={who(entry.student.id)}
                  comments={view.comments.filter((c) => c.studentId === entry.student.id)}
                  store={store}
                  classmates={hidden ? entries.filter((e) => e !== entry).map((e) => e.student) : null}
                  locked={locked}
                  at={at}
                  onAt={(row) => go(entry.student.id, row)}
                  onStep={(by) => {
                    const next = entries[number + by];
                    if (next) go(next.student.id, 0);
                  }}
                />
              </section>
            </div>
          )}
        </>
      ) : (
        <ErrorText text={view.loadError} />
      )}
    </main>
  );
}

interface RosterProps {
  entries: ScoreEntry[];
  current: string;
  who(studentId: string): string;
  onChoose(studentId: string): void;
}

function Roster({ entries, current, who, onChoose }: RosterProps) {
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <nav className="grade-roster" aria-label="Students" ref={list}>
      <ol>
        {entries.map((entry) => (
          <li key={entry.student.id}>
            <button
              type="button"
              aria-current={entry.student.id === current ? 'true' : undefined}
              onClick={() => onChoose(entry.student.id)}
            >
              <span>
                <span aria-hidden="true">{entry.student.id === current ? '▸ ' : ''}</span>
                {who(entry.student.id)}
              </span>
              <span className="grade-state">{stateOf(entry)}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
