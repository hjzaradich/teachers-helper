import { useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ClassInfo, PeopleInvoke, RosterStudent } from '../../../../shared/contract/people';
import { sortNameOf } from '../../../../shared/people/names';
import { EMPTY_ROSTER, rosterEntries, type RosterEntry } from '../../../../shared/people/roster';
import type { StudentRef } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { savedText } from '../../saved-text';
import { NameList, useRoster } from './NameList';

// `former` is on its way into the contract. The main process sends it already.
type ClassDetail = PeopleInvoke['classes:get'][1] & { former: StudentRef[] };

const getClass = async (id: string) => (await invoke('classes:get', { id })) as ClassDetail;

export function ClassPage() {
  const { id = '' } = useParams();
  const { data, error } = useQuery('classes:get', { id }, ['class', 'enrolment', 'student', 'seat', 'note']);
  const detail = data as ClassDetail | undefined;
  return (
    <main className="screen">
      <p className="back">
        <Link to="/classes">Back to classes</Link>
      </p>
      {error && !detail && <h1>Class</h1>}
      <ErrorText text={error} />
      {detail && <ClassContent key={id} {...detail} />}
    </main>
  );
}

function ClassContent({ info, students, former }: ClassDetail) {
  const { id, name, practice } = info;
  return (
    <>
      <ClassHeading info={info} />
      {practice && <PracticeNote />}
      <nav className="people-links" aria-label={name}>
        <Link to={`/classes/${id}/seating`}>Seating</Link>
        <Link to={`/classes/${id}/conference`}>Conference sheets</Link>
        <Link to={`/class-view/${id}`}>Class view</Link>
      </nav>
      <CodeList id={id} />
      <Students classId={id} practice={practice} students={students} />
      {former.length > 0 && <Former classId={id} former={former} />}
    </>
  );
}

/** Puts the focus back on the button that opened a form or question, once that is gone. */
function useReturnFocus() {
  const opener = useRef<HTMLButtonElement | null>(null);
  return {
    from: (event: MouseEvent<HTMLButtonElement>) => {
      opener.current = event.currentTarget;
    },
    back: () => requestAnimationFrame(() => opener.current?.focus()),
  };
}

function ClassHeading({ info: { id, name } }: { info: ClassInfo }) {
  const [step, setStep] = useState<'idle' | 'renaming' | { deleting: string }>('idle');
  const { error, run } = useAction();
  const navigate = useNavigate();
  const focus = useReturnFocus();
  const close = () => {
    setStep('idle');
    focus.back();
  };

  const askToDelete = (event: MouseEvent<HTMLButtonElement>) => {
    focus.from(event);
    void run(async () => setStep({ deleting: await deleteQuestion(id, name) }));
  };
  const remove = () =>
    run(async () => {
      await invoke('classes:delete', { id });
      void navigate('/classes', { replace: true });
    });

  return (
    <>
      <div className="people-heading">
        <h1>{name}</h1>
        <div className="people-buttons">
          <button
            type="button"
            onClick={(event) => {
              focus.from(event);
              setStep('renaming');
            }}
          >
            Rename class
          </button>
          <button type="button" onClick={askToDelete}>
            Delete class
          </button>
        </div>
      </div>
      {step === 'renaming' && <RenameClass id={id} name={name} onDone={close} />}
      {typeof step === 'object' && (
        <Question text={step.deleting} yes="Delete class" no="Keep it" onYes={() => void remove()} onNo={close} />
      )}
      <ErrorText text={error} />
    </>
  );
}

/** Counts the students who are in no other class, those who left this one included. */
async function deleteQuestion(id: string, name: string): Promise<string> {
  const everyone = ({ students, former }: ClassDetail) => [...students, ...former].map((student) => student.id);
  const others = (await invoke('classes:list', undefined)).filter((other) => other.id !== id);
  const elsewhere = new Set((await Promise.all(others.map(async (other) => everyone(await getClass(other.id))))).flat());
  const all = everyone(await getClass(id));
  const deleted = all.filter((student) => !elsewhere.has(student)).length;

  if (all.length === 0) return `Delete “${name}”? It has no students.`;
  if (deleted === 0) return `Delete “${name}”? No student is deleted with it, because each is in another class.`;
  const who = deleted === 1 ? '1 student is' : `${deleted} students are`;
  return `Delete “${name}”? ${who} in no other class and ${deleted === 1 ? 'is' : 'are'} deleted with it, with their notes, scores and work samples. You cannot get them back.`;
}

function RenameClass({ id, name, onDone }: { id: string; name: string; onDone(): void }) {
  const [typed, setTyped] = useState(name);
  const { error, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await invoke('classes:rename', { id, name: typed });
      onDone();
    });
  };
  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onEscape(onDone)} noValidate>
      <Field label="Class name" type="text" maxLength={100} autoFocus value={typed} onChange={setTyped} />
      <ErrorText text={error} />
      <div className="actions">
        <button type="button" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save name
        </button>
      </div>
    </form>
  );
}

function CodeList({ id }: { id: string }) {
  const [saved, setSaved] = useState('');
  const { error, run } = useAction();
  const print = (to: 'printer' | 'file') =>
    run(async () => {
      setSaved('');
      const { savedAs } = await invoke('classes:printCodes', { id, to });
      if (savedAs !== null) setSaved(savedText(savedAs));
    });
  return (
    <>
      <div className="people-buttons">
        <button type="button" onClick={() => void print('printer')}>
          Print the code list
        </button>
        <button type="button" onClick={() => void print('file')}>
          Save the code list as PDF
        </button>
      </div>
      <p className="help" role="status">
        {saved}
      </p>
      <ErrorText text={error} />
    </>
  );
}

function Students({ classId, practice, students }: { classId: string; practice: boolean; students: RosterStudent[] }) {
  const [adding, setAdding] = useState(false);
  const focus = useReturnFocus();
  const close = () => {
    setAdding(false);
    focus.back();
  };
  return (
    <>
      <div className="people-heading">
        <h2>Students</h2>
        <button
          type="button"
          onClick={(event) => {
            focus.from(event);
            setAdding(true);
          }}
        >
          Add students
        </button>
      </div>
      {adding && <AddStudents classId={classId} practice={practice} onDone={close} />}
      {students.length === 0 && <p className="help">No students in this class yet.</p>}
      <ul className="people-list" aria-label="Students">
        {students.map((student) => (
          <StudentRow key={student.id} classId={classId} student={student} />
        ))}
      </ul>
    </>
  );
}

function AddStudents({ classId, practice, onDone }: { classId: string; practice: boolean; onDone(): void }) {
  const [form, setForm] = useState(EMPTY_ROSTER);
  const [asking, setAsking] = useState(false);
  const cancel = () => (form.pasted ? setAsking(true) : onDone());
  const { roster, error: loadError } = useRoster(form, practice);
  const { error, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!roster) return;
    void run(async () => {
      const students = rosterEntries(roster.lines);
      if (typeof students === 'string') return students;
      await invoke('classes:addStudents', { id: classId, students });
      onDone();
    });
  };
  return (
    <form onSubmit={save} onKeyDown={onEscape(cancel)}>
      <NameList form={form} onChange={setForm} roster={roster} />
      <ErrorText text={error ?? loadError} />
      {asking && (
        <Question
          text="Discard these names? None of them are added yet."
          yes="Discard"
          no="Keep typing"
          onYes={onDone}
          onNo={() => setAsking(false)}
        />
      )}
      <div className="actions">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Add to class
        </button>
      </div>
    </form>
  );
}

function StudentRow({ classId, student }: { classId: string; student: RosterStudent }) {
  const [step, setStep] = useState<'idle' | 'renaming' | 'removing'>('idle');
  const { error, run } = useAction();
  const focus = useReturnFocus();
  const close = () => {
    setStep('idle');
    focus.back();
  };
  const open = (next: 'renaming' | 'removing') => (event: MouseEvent<HTMLButtonElement>) => {
    focus.from(event);
    setStep(next);
  };
  const { id, name, code } = student;

  return (
    <li>
      <div className="people-row">
        <Link to={`/classes/students/${id}`}>{name}</Link>
        <span className="code">{code}</span>
        <button type="button" aria-label={`Rename ${name}`} onClick={open('renaming')}>
          Rename
        </button>
        <button type="button" aria-label={`Remove ${name}`} onClick={open('removing')}>
          Remove
        </button>
      </div>
      {step === 'renaming' && <RenameStudent student={student} onDone={close} />}
      {step === 'removing' && (
        <Question
          text={`Remove ${name} from this class? Notes and scores are kept.`}
          yes="Remove"
          no="Keep in class"
          onYes={() => void run(() => invoke('classes:removeStudent', { id: classId, studentId: id }))}
          onNo={close}
        />
      )}
      <ErrorText text={error} />
    </li>
  );
}

function RenameStudent({ student, onDone }: { student: RosterStudent; onDone(): void }) {
  const [name, setName] = useState(student.name);
  const [sortName, setSortName] = useState(student.sortName);
  const { error, run } = useAction();
  const type = (text: string) => {
    setName(text);
    setSortName(sortNameOf(text));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { preferredName, pronunciation } = await invoke('students:get', { id: student.id });
      await invoke('students:update', { id: student.id, name, sortName, preferredName, pronunciation });
      onDone();
    });
  };
  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onEscape(onDone)} noValidate>
      <Field label="Name" type="text" maxLength={100} autoFocus value={name} onChange={type} />
      <Field label="Sorted by (last name first)" type="text" maxLength={200} value={sortName} onChange={setSortName} />
      <ErrorText text={error} />
      <div className="actions">
        <button type="button" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save name
        </button>
      </div>
    </form>
  );
}

function Former({ classId, former }: { classId: string; former: StudentRef[] }) {
  const { error, run } = useAction();
  const addBack = ({ id, name }: StudentRef) => {
    // The main process keeps the names of a student it already has, so no sort name is needed.
    const entry: RosterEntry = { name, sortName: '', studentId: id };
    return run(() => invoke('classes:addStudents', { id: classId, students: [entry] }));
  };
  return (
    <>
      <h2>Left this class</h2>
      <ErrorText text={error} />
      <ul className="people-list" aria-label="Left this class">
        {former.map((student) => (
          <li key={student.id}>
            <div className="people-row">
              <Link to={`/classes/students/${student.id}`}>{student.name}</Link>
              <span className="code">{student.code}</span>
              <button type="button" aria-label={`Add back ${student.name}`} onClick={() => void addBack(student)}>
                Add back
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}
