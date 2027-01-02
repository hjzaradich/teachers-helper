import { useCallback, useEffect, useId, useState, type FormEvent } from 'react';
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
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { SamplesPanel } from '../samples/SamplesPanel';
import { NewContactForm } from './ContactForm';
import { NoteForm } from './NoteForm';
import { Timeline } from './Timeline';
import { useFormDraft, type Fields } from './useFormDraft';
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
  // The same goes for the other two forms.
  const unsaved = useQuery('notes:getDraft', { studentId: id }, []);
  const unsavedContact = useQuery('people:getDraft', { form: 'contact', studentId: id }, []);
  const unsavedTask = useQuery('people:getDraft', { form: 'task', studentId: id }, []);
  const [noting, setNoting] = useState<boolean | null>(null);
  const [contacting, setContacting] = useState<boolean | null>(null);
  const [tasking, setTasking] = useState<boolean | null>(null);
  const [taskAdded, setTaskAdded] = useState(false);
  const [undoables, setUndoables] = useState<Undoable[]>([]);
  const { error, run } = useAction();
  const addingNote = noting ?? !!unsaved.data;
  const addingContact = contacting ?? !!unsavedContact.data;
  const addingTask = tasking ?? !!unsavedTask.data;

  const offerUndo = (done: string, undo: () => Promise<void>) =>
    setUndoables((last) => [...last, { turn: (last.at(-1)?.turn ?? 0) + 1, done, undo }]);
  const gone = useCallback((turn: number) => setUndoables((last) => last.filter((each) => each.turn !== turn)), []);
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
        <button type="button" onClick={() => setContacting(true)}>
          Add family contact
        </button>
        <button
          type="button"
          onClick={() => {
            setTaskAdded(false);
            setTasking(true);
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
      {addingContact && (
        <NewContactForm
          studentId={id}
          onDone={() => setContacting(false)}
          onAdded={(contactId) => offerUndo('Contact added.', () => invoke('contacts:delete', { id: contactId }))}
        />
      )}
      {addingTask && (
        <TaskForm
          studentId={id}
          onAdded={() => {
            setTaskAdded(true);
            setTasking(false);
          }}
          onCancel={() => setTasking(false)}
        />
      )}
      <p className="help" role="status">
        {taskAdded && 'Task added. You find it on Today.'}
      </p>
      {/* The element stays, so that a screen reader announces what is put in it. */}
      <div role="status">
        {undoables.map((undoable) => (
          <UndoLine
            key={undoable.turn}
            undoable={undoable}
            onUndo={() =>
              void run(async () => {
                gone(undoable.turn);
                await undoable.undo();
              })
            }
            onGone={gone}
          />
        ))}
      </div>
      <ErrorText text={error ?? timeline.error} />
      {timeline.data && <Timeline entries={timeline.data} onDelete={remove} />}
    </>
  );
}

interface UndoLineProps {
  undoable: Undoable;
  onUndo(): void;
  onGone(turn: number): void;
}

/** One thing that can be taken back, for a few seconds from when it appears. */
function UndoLine({ undoable: { turn, done }, onUndo, onGone }: UndoLineProps) {
  const textId = useId();
  useEffect(() => {
    const timer = setTimeout(() => onGone(turn), UNDO_MS);
    return () => clearTimeout(timer);
  }, [turn, onGone]);

  return (
    <p className="people-undo">
      <span id={textId}>{done}</span>{' '}
      {/* It takes the focus from what has just gone. */}
      <button type="button" autoFocus aria-describedby={textId} onClick={onUndo}>
        Undo
      </button>
    </p>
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

const EMPTY_NAME = 'Type a name. An empty name is not saved.';

/** Saved as she types. */
function EditDetails({ student, onDone }: { student: Student; onDone(): void }) {
  const { id, name, sortName, preferredName, pronunciation } = student;
  // Kept while the name is empty.
  const [opened] = useState({ name, sortName, preferredName, pronunciation });
  const send = (next: typeof opened) =>
    invoke('students:update', {
      id,
      ...next,
      ...(!next.name.trim() && { name: opened.name, sortName: opened.sortName }),
    });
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
    <form
      className="narrow-form"
      onSubmit={(event) => {
        event.preventDefault();
        done();
      }}
      onKeyDown={onEscape(done)}
      noValidate
    >
      <Field label="Name" type="text" maxLength={100} autoFocus value={typed.name} onChange={typeName} />
      {!typed.name.trim() && <p className="help" role="status">{EMPTY_NAME}</p>}
      <Field
        label="Sorted by (last name first)"
        type="text"
        maxLength={200}
        value={typed.sortName}
        onChange={(value) => change({ sortName: value })}
      />
      <Field
        label="Preferred name"
        type="text"
        maxLength={100}
        value={typed.preferredName}
        onChange={(value) => change({ preferredName: value })}
      />
      <Field
        label="Pronunciation"
        type="text"
        maxLength={200}
        value={typed.pronunciation}
        onChange={(value) => change({ pronunciation: value })}
      />
      <ErrorText text={error ?? field.error} />
      <div className="actions">
        <button type="submit" className="primary">
          Done
        </button>
      </div>
    </form>
  );
}

interface TaskFormProps {
  studentId: string;
  onAdded(): void;
  onCancel(): void;
}

function TaskForm(props: TaskFormProps) {
  const { data, error } = useQuery('people:getDraft', { form: 'task', studentId: props.studentId }, []);
  // The fields wait for what was kept, so that typing cannot take its place.
  return data === undefined ? <ErrorText text={error} /> : <NewTask {...props} kept={data} />;
}

function NewTask({ studentId, onAdded, onCancel, kept }: TaskFormProps & { kept: Fields | null }) {
  const [typed, setTyped] = useState({ title: kept?.title ?? '', dueDate: kept?.dueDate ?? '' });
  const draft = useFormDraft('task', studentId);
  const { error, run } = useAction();
  const change = (next: Partial<typeof typed>) => {
    const all = { ...typed, ...next };
    setTyped(all);
    draft.keep(all.title || all.dueDate ? all : null);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { title, dueDate } = typed;
      await invoke('tasks:add', { title, dueDate: dueDate || null, link: { kind: 'student', id: studentId } });
      await draft.drop();
      onAdded();
    });
  };
  const cancel = () =>
    void run(async () => {
      await draft.drop();
      onCancel();
    });

  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onEscape(cancel)} noValidate>
      <Field
        label="Task"
        type="text"
        maxLength={500}
        autoFocus
        value={typed.title}
        onChange={(title) => change({ title })}
      />
      <Field label="Due date" type="date" value={typed.dueDate} onChange={(dueDate) => change({ dueDate })} />
      <ErrorText text={error ?? draft.error} />
      <div className="actions">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Add task
        </button>
      </div>
    </form>
  );
}
