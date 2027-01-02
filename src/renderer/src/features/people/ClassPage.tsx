import { useRef, useState, type FormEvent, type MouseEvent, type ReactNode, type RefObject } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { ClassInfo, PeopleInvoke, RosterEntry, RosterStudent, Student } from '../../../../shared/contract/people';
import { sortNameOf } from '../../../../shared/people/names';
import { EMPTY_ROSTER, rosterEntries, type RosterForm } from '../../../../shared/people/roster';
import type { StudentRef } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { savedText } from '../../saved-text';
import { NameList, useRoster } from './NameList';
import { useRosterDraft, type RosterDraft } from './useRosterDraft';

type ClassDetail = PeopleInvoke['classes:get'][1];

const getClass = (id: string) => invoke('classes:get', { id });

export function ClassPage() {
  const { id = '' } = useParams();
  const { data, error } = useQuery('classes:get', { id }, ['class', 'enrolment', 'student', 'seat', 'note']);
  return (
    <main className="screen">
      <p className="back">
        <Link to="/classes">Back to classes</Link>
      </p>
      {error && !data && <h1>Class</h1>}
      <ErrorText text={error} />
      {data && <ClassContent key={id} {...data} />}
    </main>
  );
}

function ClassContent({ info, students, former }: ClassDetail) {
  const { id, name, practice } = info;
  return (
    <>
      <ClassHeading
        info={info}
        roster={JSON.stringify([students.map((student) => student.id), former.map((student) => student.id)])}
      />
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
function useReturnFocus(otherwise?: RefObject<HTMLButtonElement | null>) {
  // Null for a form that was open from the start, as one that is restored is.
  const opener = useRef<HTMLButtonElement | null>(null);
  return {
    from: (event: MouseEvent<HTMLButtonElement>) => {
      opener.current = event.currentTarget;
    },
    back: () => requestAnimationFrame(() => (opener.current ?? otherwise?.current)?.focus()),
  };
}

/** `roster` is who is and was in the class, as one text that changes when they do. */
function ClassHeading({ info: { id, name }, roster }: { info: ClassInfo; roster: string }) {
  const [step, setStep] = useState<'idle' | 'renaming' | { deleting: string; of: string }>('idle');
  // The question counts who would be deleted, so it goes when they change.
  if (typeof step === 'object' && step.of !== roster) setStep('idle');
  const { error, run } = useAction();
  const navigate = useNavigate();
  const focus = useReturnFocus();
  const close = () => {
    setStep('idle');
    focus.back();
  };

  const askToDelete = (event: MouseEvent<HTMLButtonElement>) => {
    focus.from(event);
    void run(async () => setStep({ deleting: await deleteQuestion(id, name), of: roster }));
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
  // Kept while the name is empty.
  const [opened] = useState(name);
  const send = (next: string) => invoke('classes:rename', { id, name: next.trim() ? next : opened });
  const field = useAutoSave({ value: opened, target: id, save: send });
  const { error, run } = useAction();
  const done = () =>
    void run(async () => {
      await send(field.text);
      onDone();
    });
  return (
    <RenameForm error={error ?? field.error} onDone={done}>
      <Field label="Class name" type="text" maxLength={100} autoFocus value={field.text} onChange={field.setText} />
      {!field.text.trim() && <EmptyName />}
    </RenameForm>
  );
}

/** The names of a student or a class are saved as they are typed, so the only button is Done. */
function RenameForm({ error, onDone, children }: { error: string | null; onDone(): void; children: ReactNode }) {
  return (
    <form
      className="narrow-form"
      onSubmit={(event) => {
        event.preventDefault();
        onDone();
      }}
      onKeyDown={onEscape(onDone)}
      noValidate
    >
      {children}
      <ErrorText text={error} />
      <div className="actions">
        <button type="submit" className="primary">
          Done
        </button>
      </div>
    </form>
  );
}

function EmptyName() {
  return (
    <p className="help" role="status">
      Type a name. An empty name is not saved.
    </p>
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
  // Until she opens or closes it, it is open if names were typed and not added.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const unsaved = useQuery('classes:getDraft', { classId }, []);
  const adding = chosen ?? !!unsaved.data;
  const addButton = useRef<HTMLButtonElement>(null);
  const focus = useReturnFocus(addButton);
  const heading = useRef<HTMLHeadingElement>(null);
  const close = () => {
    setChosen(false);
    focus.back();
  };
  return (
    <>
      <div className="people-heading">
        <h2 ref={heading} tabIndex={-1}>
          Students
        </h2>
        <button
          type="button"
          ref={addButton}
          onClick={(event) => {
            focus.from(event);
            setChosen(true);
          }}
        >
          Add students
        </button>
      </div>
      {adding && <AddStudents classId={classId} practice={practice} students={students} onDone={close} />}
      {students.length === 0 && <p className="help">No students in this class yet.</p>}
      <ul className="people-list" aria-label="Students">
        {/* When a row goes, the focus that was in it goes to the heading. */}
        {students.map((student) => (
          <StudentRow key={student.id} classId={classId} student={student} onRemoved={() => heading.current?.focus()} />
        ))}
      </ul>
    </>
  );
}

interface AddStudentsProps {
  classId: string;
  practice: boolean;
  /** Who is in the class now. */
  students: RosterStudent[];
  onDone(): void;
}

function AddStudents(props: AddStudentsProps) {
  const kept = useRosterDraft(props.classId);
  return kept.draft === undefined ? null : <AddForm {...props} kept={kept} />;
}

function AddForm({ classId, practice, students, onDone, kept }: AddStudentsProps & { kept: RosterDraft }) {
  const [form, setForm] = useState(kept.draft?.form ?? EMPTY_ROSTER);
  const [asking, setAsking] = useState(false);
  const { roster, error: loadError } = useRoster(form, practice);
  const { error, run } = useAction();
  const type = (next: RosterForm) => {
    setForm(next);
    kept.keep('', next);
  };
  const discard = () =>
    void run(async () => {
      await kept.discard();
      onDone();
    });
  const cancel = () => (form.pasted ? setAsking(true) : discard());
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!roster) return;
    void run(async () => {
      const entries = rosterEntries(roster.lines, new Set(students.map((student) => student.id)));
      if (typeof entries === 'string') return entries;
      kept.hold();
      try {
        await invoke('classes:addStudents', { id: classId, students: entries });
      } catch (thrown) {
        kept.release('', form);
        throw thrown;
      }
      await kept.discard();
      onDone();
    });
  };
  return (
    <form onSubmit={save} onKeyDown={onEscape(cancel)}>
      <NameList form={form} onChange={type} roster={roster} />
      <ErrorText text={error ?? kept.error ?? loadError} />
      {asking && (
        <Question
          text="Discard these names? None of them are added yet."
          yes="Discard"
          no="Keep typing"
          onYes={discard}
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

interface StudentRowProps {
  classId: string;
  student: RosterStudent;
  onRemoved(): void;
}

function StudentRow({ classId, student, onRemoved }: StudentRowProps) {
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
          onYes={() =>
            void run(async () => {
              await invoke('classes:removeStudent', { id: classId, studentId: id });
              onRemoved();
            })
          }
          onNo={close}
        />
      )}
      <ErrorText text={error} />
    </li>
  );
}

function RenameStudent({ student, onDone }: { student: RosterStudent; onDone(): void }) {
  // For the rest of what `students:update` takes. Not asked for again, as nothing else changes it here.
  const { data, error } = useQuery('students:get', { id: student.id }, []);
  return data ? <StudentNames student={data} onDone={onDone} /> : <ErrorText text={error} />;
}

function StudentNames({ student, onDone }: { student: Student; onDone(): void }) {
  const { id, name, sortName, preferredName, pronunciation } = student;
  // Kept while the name is empty.
  const [opened] = useState({ name, sortName });
  const send = (next: typeof opened) =>
    invoke('students:update', { id, preferredName, pronunciation, ...(next.name.trim() ? next : opened) });
  const field = useAutoSave({
    value: JSON.stringify(opened),
    target: id,
    save: (json) => send(JSON.parse(json) as typeof opened),
  });
  const typed = JSON.parse(field.text) as typeof opened;
  const change = (next: Partial<typeof opened>) => field.setText(JSON.stringify({ ...typed, ...next }));
  // A sort name of her own stays.
  const typeName = (text: string) =>
    change({ name: text, ...(typed.sortName === sortNameOf(typed.name) && { sortName: sortNameOf(text) }) });
  const { error, run } = useAction();
  const done = () =>
    void run(async () => {
      await send(typed);
      onDone();
    });
  return (
    <RenameForm error={error ?? field.error} onDone={done}>
      <Field label="Name" type="text" maxLength={100} autoFocus value={typed.name} onChange={typeName} />
      {!typed.name.trim() && <EmptyName />}
      <Field
        label="Sorted by (last name first)"
        type="text"
        maxLength={200}
        value={typed.sortName}
        onChange={(value) => change({ sortName: value })}
      />
    </RenameForm>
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
