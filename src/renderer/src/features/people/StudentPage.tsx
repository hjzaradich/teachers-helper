import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Student } from '../../../../shared/contract/people';
import { sortNameOf } from '../../../../shared/people/names';
import { UNDO_MS } from '../../../../shared/people/undo';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { SamplesPanel } from '../samples/SamplesPanel';
import { ContactForm } from './ContactForm';
import { NoteForm } from './NoteForm';
import { Timeline } from './Timeline';
import './style.css';

// Everything that the timeline is made from.
const TIMELINE_TABLES = [
  'note', 'tag', 'contact', 'sample', 'score', 'criterion_score', 'comment_use', 'assignment', 'assignment_class',
  'rubric', 'criterion', 'level', 'class', 'enrolment',
];

export function StudentPage() {
  const { id = '' } = useParams();
  const { data, error } = useQuery('students:get', { id }, ['student', 'enrolment', 'class']);
  return (
    <main className="screen">
      <p className="back">
        <Link to="/classes">Back to classes</Link>
      </p>
      {error && !data && <h1>Student</h1>}
      <ErrorText text={error} />
      {data && <StudentContent key={id} student={data} />}
      <SamplesPanel key={`samples ${id}`} studentId={id} />
    </main>
  );
}

/** What can be taken back for a few seconds. */
interface Undoable {
  /** Counts up, so that the next one is told from this one even if it says the same. */
  turn: number;
  done: string;
  undo(): Promise<void>;
}

function StudentContent({ student }: { student: Student }) {
  const { id } = student;
  const timeline = useQuery('students:timeline', { id }, TIMELINE_TABLES);
  // Until she opens or closes it, the note form is open if a note was typed and not saved.
  const unsaved = useQuery('notes:getDraft', { studentId: id }, []);
  const [noting, setNoting] = useState<boolean | null>(null);
  const [form, setForm] = useState<'contact' | 'task' | null>(null);
  const [taskAdded, setTaskAdded] = useState(false);
  const [undoable, setUndoable] = useState<Undoable | null>(null);
  const { error, run } = useAction();
  const addingNote = noting ?? !!unsaved.data;

  const offerUndo = (done: string, undo: () => Promise<void>) =>
    setUndoable((last) => ({ turn: (last?.turn ?? 0) + 1, done, undo }));
  const remove = (kind: 'note' | 'contact', entryId: string) =>
    void run(async () => {
      await invoke(`${kind}s:delete`, { id: entryId });
      offerUndo(kind === 'note' ? 'Note deleted.' : 'Contact deleted.', () =>
        invoke(`${kind}s:undoDelete`, { id: entryId }),
      );
    });

  return (
    <>
      <Heading student={student} />
      {student.practice && <PracticeNote />}
      <div className="people-buttons people-actions">
        <button type="button" onClick={() => setNoting(true)}>
          Add note
        </button>
        <button type="button" onClick={() => setForm('contact')}>
          Add family contact
        </button>
        <button
          type="button"
          onClick={() => {
            setTaskAdded(false);
            setForm('task');
          }}
        >
          Add a task
        </button>
        <Link to={`/classes/students/${id}/conference`}>Conference sheet</Link>
      </div>
      {addingNote && (
        <NoteForm
          studentId={id}
          source="page"
          onDone={() => setNoting(false)}
          onSaved={(note) => offerUndo('Note saved.', () => invoke('notes:delete', { id: note.id }))}
        />
      )}
      {form === 'contact' && (
        <ContactForm
          studentId={id}
          onDone={() => setForm(null)}
          onAdded={(contactId) => offerUndo('Contact added.', () => invoke('contacts:delete', { id: contactId }))}
        />
      )}
      {form === 'task' && (
        <TaskForm
          studentId={id}
          onAdded={() => {
            setTaskAdded(true);
            setForm(null);
          }}
          onCancel={() => setForm(null)}
        />
      )}
      <p className="help" role="status">
        {taskAdded && 'Task added. You find it on Today.'}
      </p>
      <UndoLine
        undoable={undoable}
        onUndo={(taken) =>
          void run(async () => {
            setUndoable(null);
            await taken.undo();
          })
        }
        onGone={setUndoable}
      />
      <ErrorText text={error ?? timeline.error} />
      {timeline.data && <Timeline entries={timeline.data} onDelete={remove} />}
    </>
  );
}

interface UndoLineProps {
  undoable: Undoable | null;
  onUndo(taken: Undoable): void;
  onGone(nothing: null): void;
}

function UndoLine({ undoable, onUndo, onGone }: UndoLineProps) {
  useEffect(() => {
    if (!undoable) return;
    const timer = setTimeout(() => onGone(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undoable, onGone]);

  // The empty element stays, so that a screen reader announces what is put in it.
  return (
    <div role="status">
      {undoable && (
        <p className="people-undo">
          {undoable.done}{' '}
          {/* A new button for each, so that each takes the focus from what has just gone. */}
          <button key={undoable.turn} type="button" autoFocus onClick={() => onUndo(undoable)}>
            Undo
          </button>
        </p>
      )}
    </div>
  );
}

function Heading({ student }: { student: Student }) {
  const { id, name, preferredName, pronunciation, code, classes } = student;
  const [step, setStep] = useState<'idle' | 'editing' | 'deleting'>('idle');
  const { error, run } = useAction();
  const navigate = useNavigate();
  const close = () => setStep('idle');
  const remove = () =>
    run(async () => {
      close();
      const back = classes[0] ? `/classes/${classes[0].id}` : '/classes';
      await invoke('students:delete', { id });
      void navigate(back, { replace: true });
    });

  return (
    <>
      <div className="people-heading">
        <h1>{name}</h1>
        <div className="people-buttons">
          <button type="button" onClick={() => setStep('editing')}>
            Edit details
          </button>
          <button type="button" onClick={() => setStep('deleting')}>
            Delete student
          </button>
        </div>
      </div>
      <p className="people-quiet">
        {preferredName && <span>Goes by {preferredName}</span>}
        {pronunciation && <span>Said: {pronunciation}</span>}
        <span>
          Code <span className="code">{code}</span>
        </span>
        {classes.length === 0 && <span>In no class now</span>}
        {classes.map((each) => (
          <Link key={each.id} to={`/classes/${each.id}`}>
            {each.name}
          </Link>
        ))}
      </p>
      {step === 'editing' && <EditDetails student={student} onDone={close} />}
      {step === 'deleting' && (
        <Question
          text={`Delete ${name}? Their notes, scores, family contacts, work samples and the tasks about them are deleted too. You cannot get them back.`}
          yes="Delete student"
          no="Keep student"
          onYes={() => void remove()}
          onNo={close}
        />
      )}
      <ErrorText text={error} />
    </>
  );
}

function EditDetails({ student, onDone }: { student: Student; onDone(): void }) {
  const [name, setName] = useState(student.name);
  const [sortName, setSortName] = useState(student.sortName);
  const [preferredName, setPreferredName] = useState(student.preferredName);
  const [pronunciation, setPronunciation] = useState(student.pronunciation);
  const { error, run } = useAction();
  const typeName = (text: string) => {
    setName(text);
    // A sort name of her own stays.
    if (sortName === sortNameOf(name)) setSortName(sortNameOf(text));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await invoke('students:update', { id: student.id, name, sortName, preferredName, pronunciation });
      onDone();
    });
  };
  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onEscape(onDone)} noValidate>
      <Field label="Name" type="text" maxLength={100} autoFocus value={name} onChange={typeName} />
      <Field label="Sorted by (last name first)" type="text" maxLength={200} value={sortName} onChange={setSortName} />
      <Field label="Preferred name" type="text" maxLength={100} value={preferredName} onChange={setPreferredName} />
      <Field label="Pronunciation" type="text" maxLength={200} value={pronunciation} onChange={setPronunciation} />
      <ErrorText text={error} />
      <div className="actions">
        <button type="button" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save details
        </button>
      </div>
    </form>
  );
}

function TaskForm({ studentId, onAdded, onCancel }: { studentId: string; onAdded(): void; onCancel(): void }) {
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState('');
  const { error, run } = useAction();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await invoke('tasks:add', { title, dueDate: dueDate || null, link: { kind: 'student', id: studentId } });
      onAdded();
    });
  };
  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onEscape(onCancel)} noValidate>
      <Field label="Task" type="text" maxLength={500} autoFocus value={title} onChange={setTitle} />
      <Field label="Due date" type="date" value={dueDate} onChange={setDueDate} />
      <ErrorText text={error} />
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Add task
        </button>
      </div>
    </form>
  );
}
