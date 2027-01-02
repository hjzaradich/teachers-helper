// The screen for scoring one class on one assignment: the roster, and beside it a way of scoring.
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router';
import type { ScoreEntry, ScoreSheet } from '../../../../shared/contract/grading';
import { ErrorText } from '../../components/ErrorText';
import { PracticeNote } from '../../components/PracticeNote';
import { ByStudent } from './ByStudent';
import { useSheet } from './useSheet';

interface Place {
  studentId: string;
  /** Null for the overall comments. */
  criterionId: string | null;
}

// Where she was on each sheet, until the app quits. Ids only: a lock leaves nothing else in the window.
const places = new Map<string, Place>();

export function Scoring() {
  const { assignmentId = '', classId = '' } = useParams();
  return <Sheet key={`${assignmentId}/${classId}`} assignmentId={assignmentId} classId={classId} />;
}

const firstToScore = (entries: ScoreEntry[]) => entries.find((e) => e.status === 'open') ?? entries[0];

function Sheet({ assignmentId, classId }: { assignmentId: string; classId: string }) {
  const { store, view } = useSheet(assignmentId, classId);
  const { sheet } = view;
  const key = `${assignmentId}/${classId}`;
  const [place, setPlace] = useState(() => places.get(key) ?? null);
  const { pathname } = useLocation();

  const entry = sheet && (sheet.entries.find((e) => e.student.id === place?.studentId) ?? firstToScore(sheet.entries));
  const criteria = sheet?.rubric.criteria ?? [];
  const found = place?.criterionId === null ? criteria.length : criteria.findIndex((c) => c.id === place?.criterionId);
  const at = Math.max(found, 0);

  const go = (studentId: string, row: number) => setPlace({ studentId, criterionId: criteria[row]?.id ?? null });

  // Who she starts on is fixed as soon as the sheet is there: a mark would otherwise change who is first to score.
  if (entry && entry.student.id !== place?.studentId) go(entry.student.id, at);

  useEffect(() => {
    if (place) places.set(key, place);
  }, [key, place]);

  const number = sheet && entry ? sheet.entries.indexOf(entry) : -1;

  return (
    <main className="screen grade-scoring">
      <p className="back">
        <Link to="/grading">Assignments</Link>
      </p>
      {sheet ? (
        <>
          <div className="grade-head">
            <div>
              <h1>{sheet.title}</h1>
              <p className="help">
                {sheet.className}
                {entry && ` · Student ${number + 1} of ${sheet.entries.length}`}
              </p>
            </div>
            <Link to={`/grading/rubrics/${sheet.rubric.id}`} state={{ back: pathname }}>
              Edit rubric
            </Link>
          </div>
          {sheet.practice && <PracticeNote />}
          {view.failed.map((failure) => (
            <div key={failure.key} className="grade-failure">
              <ErrorText text={failure.message} />
              <button type="button" onClick={() => store.dismiss(failure.key)}>
                Dismiss
              </button>
            </div>
          ))}
          <ErrorText text={view.loadError} />
          {entry ? (
            <div className="grade-columns">
              <Roster sheet={sheet} current={entry.student.id} onChoose={(id) => go(id, 0)} />
              <section aria-label={entry.student.name}>
                <h2>{entry.student.name}</h2>
                <p className="help" role="status">
                  {stateOf(entry)}
                  {entry.percent !== null && ` · ${entry.percent}%`}
                </p>
                <ByStudent
                  key={entry.student.id}
                  sheet={sheet}
                  entry={entry}
                  comments={view.comments.filter((c) => c.studentId === entry.student.id)}
                  store={store}
                  at={at}
                  onAt={(row) => go(entry.student.id, row)}
                  onStep={(by) => {
                    const next = sheet.entries[number + by];
                    if (next) go(next.student.id, 0);
                  }}
                />
              </section>
            </div>
          ) : (
            <p className="help">No students are in this class.</p>
          )}
        </>
      ) : (
        <ErrorText text={view.loadError} />
      )}
    </main>
  );
}

const STATES = { scored: '✓ Scored', missing: '✗ Missing', excused: '– Excused' };

function stateOf({ status, levels, late }: ScoreEntry): string {
  const state = status === 'open' ? (Object.keys(levels).length > 0 ? '◐ Part scored' : '○ Not scored') : STATES[status];
  return late ? `${state} · Late` : state;
}

interface RosterProps {
  sheet: ScoreSheet;
  current: string;
  onChoose(studentId: string): void;
}

function Roster({ sheet, current, onChoose }: RosterProps) {
  const list = useRef<HTMLElement>(null);
  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  return (
    <nav className="grade-roster" aria-label="Students" ref={list}>
      <ol>
        {sheet.entries.map((entry) => (
          <li key={entry.student.id}>
            <button
              type="button"
              aria-current={entry.student.id === current ? 'true' : undefined}
              onClick={() => onChoose(entry.student.id)}
            >
              <span>
                <span aria-hidden="true">{entry.student.id === current ? '▸ ' : ''}</span>
                {entry.student.name}
              </span>
              <span className="grade-state">{stateOf(entry)}</span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
