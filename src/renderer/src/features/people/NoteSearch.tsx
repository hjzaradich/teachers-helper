import { useId, useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router';
import type { NoteFilter, PeopleInvoke } from '../../../../shared/contract/people';
import { isRealDate } from '../../../../shared/dates';
import { namesWithCodes } from '../../../../shared/people/labels';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { useQuery } from '../../hooks/useQuery';
import { dayWords } from './Timeline';
import './style.css';

type Found = PeopleInvoke['notes:search'][1]['notes'];

export function NoteSearch() {
  const [params] = useSearchParams();
  const classId = params.get('class');
  return (
    <main className="screen">
      <p className="back">
        <Link to="/classes">Back to classes</Link>
      </p>
      <h1>Find notes</h1>
      {/* A new search when she comes from another class, or by the search box. */}
      <Search key={classId} fromClass={classId} />
    </main>
  );
}

function Search({ fromClass }: { fromClass: string | null }) {
  const [filter, setFilter] = useState<NoteFilter>({ text: '', tagId: null, classId: fromClass, from: '', to: '' });
  const change = (next: Partial<NoteFilter>) => setFilter({ ...filter, ...next });
  const tags = useQuery('tags:list', undefined, ['tag']);
  const classes = useQuery('classes:list', undefined, ['class', 'enrolment']);
  // A day that is only partly typed, such as with the year 0020, narrows nothing yet.
  const day = (typed: string | null) => (typed && isRealDate(typed) ? typed : null);
  const from = day(filter.from);
  const to = day(filter.to);

  return (
    <>
      <div className="people-search">
        <Field
          label="Words in the note or name"
          type="search"
          maxLength={200}
          autoFocus
          value={filter.text}
          onChange={(text) => change({ text })}
        />
        <Choice label="Tag" any="Any tag" value={filter.tagId} options={tags.data} onChange={(tagId) => change({ tagId })} />
        <Choice
          label="Class"
          any="Any class"
          value={filter.classId}
          options={classes.data}
          onChange={(classId) => change({ classId })}
        />
        <Field label="From" type="date" value={filter.from ?? ''} onChange={(from) => change({ from })} />
        <Field label="To" type="date" value={filter.to ?? ''} onChange={(to) => change({ to })} />
      </div>
      <ErrorText text={tags.error ?? classes.error} />
      {from && to && to < from ? (
        <p className="help" role="status">
          “To” is before “From”, so no day can match. Change one of them.
        </p>
      ) : (
        <Results filter={{ ...filter, from, to }} />
      )}
    </>
  );
}

interface ChoiceProps {
  label: string;
  /** The choice that narrows nothing. */
  any: string;
  value: string | null;
  options: { id: string; name: string }[] | undefined;
  onChange(id: string | null): void;
}

function Choice({ label, any, value, options, onChange }: ChoiceProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {/* Made anew once the options are there, so that the one chosen beforehand shows. */}
      <select key={String(!!options)} id={id} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">{any}</option>
        {options?.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </div>
  );
}

function Results({ filter }: { filter: NoteFilter }) {
  const { data, error } = useQuery('notes:search', filter, ['note', 'tag', 'student', 'enrolment']);
  const students = useQuery('students:list', undefined, ['student', 'enrolment', 'class']);
  // What was found stays until the next answer is there, so that the list does not blink at each letter.
  const [last, setLast] = useState(data);
  if (data && data !== last) setLast(data);
  // Not under the error of a later search, as if it were what that one found.
  if (error && !data && last) setLast(undefined);
  const found = data ?? last;
  if (!found || !students.data) return <ErrorText text={error ?? students.error} />;

  const madeUp = new Set(students.data.filter((student) => student.practice).map((student) => student.id));
  const own = found.notes.filter((note) => !madeUp.has(note.studentId));
  const practice = found.notes.filter((note) => madeUp.has(note.studentId));
  const names = namesWithCodes(students.data);
  return (
    <>
      <ErrorText text={error} />
      {found.notes.length === 0 && <p className="help">No notes found.</p>}
      {found.more && <p className="help">Showing the newest 200. Narrow it down to see others.</p>}
      {own.length > 0 && <Notes label="Found notes" notes={own} names={names} />}
      {practice.length > 0 && (
        <Notes label={own.length ? 'Found practice notes' : 'Found notes'} notes={practice} names={names}>
          <PracticeNote />
        </Notes>
      )}
    </>
  );
}

interface NotesProps {
  label: string;
  notes: Found;
  /** What to call each student, by id. */
  names: Map<string, string>;
  children?: ReactNode;
}

function Notes({ label, notes, names, children }: NotesProps) {
  return (
    <>
      {children}
      <ul className="people-list" aria-label={label}>
        {notes.map((note) => (
          <li key={note.id}>
            <Link to={`/classes/students/${note.studentId}`}>{names.get(note.studentId) ?? note.studentName}</Link>
            <p className="people-quiet">{[dayWords(note.day), note.tag?.name].filter(Boolean).join(' · ')}</p>
            <p className="people-text">{note.text}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
