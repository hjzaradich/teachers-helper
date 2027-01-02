import { useId, useRef, useState, type RefObject } from 'react';
import { Link } from 'react-router';
import type { PeopleInvoke, RosterStudent } from '../../../../shared/contract/people';
import { namesWithCodes } from '../../../../shared/people/labels';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { NoteForm } from './NoteForm';
import { dayWords } from './Timeline';
import { useUndo } from './useUndo';
import './style.css';

const TITLE = "Who haven't I noticed?";
const MOST_DAYS = 120;

/** Closed until asked for, so that a class page does not list everyone twice. */
export function Unnoticed({ classId, students }: { classId: string; students: RosterStudent[] }) {
  const [open, setOpen] = useState(false);
  const title = useRef<HTMLButtonElement>(null);
  return (
    <section className="people-unnoticed">
      <h2>
        <button type="button" ref={title} aria-expanded={open} onClick={() => setOpen(!open)}>
          {TITLE}
        </button>
      </h2>
      {open && <Gaps classId={classId} names={namesWithCodes(students)} title={title} />}
    </section>
  );
}

interface GapsProps {
  classId: string;
  /** What to call each student of the class, by id. */
  names: Map<string, string>;
  title: RefObject<HTMLButtonElement | null>;
}

function Gaps({ classId, names, title }: GapsProps) {
  const { data, error } = useQuery('notes:unnoticed', { classId }, [
    'class', 'enrolment', 'student', 'note', 'app_value',
  ]);
  return (
    <>
      <ErrorText text={error} />
      {data && <GapList {...data} names={names} title={title} />}
    </>
  );
}

function GapList({ days, students, names, title }: PeopleInvoke['notes:unnoticed'][1] & Omit<GapsProps, 'classId'>) {
  /** Whose note is being written, as their row was and where it stood. */
  const [noting, setNoting] = useState<{ row: (typeof students)[number]; at: number } | null>(null);
  // One who has left the list, such as by a note from elsewhere, keeps their row until the form is done.
  const listed = students.some(({ student }) => student.id === noting?.row.student.id);
  const rows = !noting || listed ? students : [...students.slice(0, noting.at), noting.row, ...students.slice(noting.at)];
  const daysId = useId();
  const opener = useRef<HTMLButtonElement | null>(null);
  const { error, run } = useAction();
  const undo = useUndo(run);
  const close = () => {
    // The row goes with its button, so the focus goes to the title.
    if (!listed) opener.current = title.current;
    setNoting(null);
    requestAnimationFrame(() => opener.current?.focus());
  };

  return (
    <>
      <p>
        <label htmlFor={daysId}>Days without a note</label>{' '}
        <select
          id={daysId}
          value={days}
          onChange={(event) => {
            const chosen = Number(event.target.value);
            void run(() => invoke('notes:setUnnoticedDays', { days: chosen }));
          }}
        >
          {Array.from({ length: MOST_DAYS }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1}
            </option>
          ))}
        </select>
      </p>
      {undo.lines}
      <ErrorText text={error} />
      {rows.length === 0 && (
        <p className="help" role="status">
          Everyone has a note from the last {days === 1 ? 'day' : `${days} days`}.
        </p>
      )}
      <ul className="people-list" aria-label={TITLE}>
        {rows.map((row, at) => {
          const { student: { id }, lastNoteDay } = row;
          // One who has left the class keeps a row only while the form is open.
          const name = names.get(id) ?? row.student.name;
          return (
            <li key={id}>
              <div className="people-row">
                <Link to={`/classes/students/${id}`}>{name}</Link>
                <span className="people-quiet">{lastNoteDay ? `Last note ${dayWords(lastNoteDay)}` : 'No note yet'}</span>
                <button
                  type="button"
                  aria-label={`Add note for ${name}`}
                  onClick={(event) => {
                    opener.current = event.currentTarget;
                    setNoting({ row, at });
                  }}
                >
                  Add note
                </button>
              </div>
              {noting?.row.student.id === id && (
                <NoteForm
                  key={undo.formKey}
                  studentId={id}
                  source="page"
                  onDone={close}
                  onSaved={(note) => {
                    // The row goes with its button, so the focus goes to the title.
                    opener.current = title.current;
                    undo.offerNote(note, () => setNoting({ row, at }));
                  }}
                />
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}
