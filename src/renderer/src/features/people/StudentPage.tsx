import { useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Student } from '../../../../shared/contract/people';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { PracticeNote } from '../../components/PracticeNote';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { SamplesPanel } from '../samples/SamplesPanel';
import { AsTypedForm, useAsTyped } from './AsTypedForm';
import { NewContactForm } from './ContactForm';
import { NoteForm } from './NoteForm';
import { namesToSave, StudentNameFields } from './StudentNameFields';
import { Timeline } from './Timeline';
import { useFormDraft, type Fields } from './useFormDraft';
import { useKeepTyping } from './useKeepTyping';
import { useUndo } from './useUndo';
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
  const { error, run } = useAction();
  const noteButton = useRef<HTMLButtonElement>(null);
  const contactButton = useRef<HTMLButtonElement>(null);
  const addingNote = noting ?? !!unsaved.data;
  const addingContact = contacting ?? !!unsavedContact.data;
  const addingTask = tasking ?? !!unsavedTask.data;

  const undo = useUndo(run);
  const remove = (kind: 'note' | 'contact', entryId: string) =>
    void run(async () => {
      await invoke(`${kind}s:delete`, { id: entryId });
      undo.offer({
        done: kind === 'note' ? 'Note deleted.' : 'Contact deleted.',
        deletion: true,
        undo: () => invoke(`${kind}s:undoDelete`, { id: entryId }),
      });
    });

  return (
    <>
      <Heading student={student} />
      {student.practice && <PracticeNote />}
      <div className="people-buttons people-actions">
        <button type="button" ref={noteButton} onClick={() => setNoting(true)}>
          Add note
        </button>
        <button type="button" ref={contactButton} onClick={() => setContacting(true)}>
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
          key={undo.formKey}
          studentId={id}
          source="page"
          onDone={() => setNoting(false)}
          onSaved={(note) => {
            undo.offerNote(note, () => setNoting(true));
            // Not to Undo, where what she types next would take the note back.
            noteButton.current?.focus();
          }}
        />
      )}
      {addingContact && (
        <NewContactForm
          studentId={id}
          onDone={() => setContacting(false)}
          onAdded={(contactId) => {
            undo.offer({
              done: 'Contact added.',
              deletion: false,
              undo: () => invoke('contacts:delete', { id: contactId }),
            });
            contactButton.current?.focus();
          }}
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
      {undo.lines}
      <ErrorText text={error ?? timeline.error} />
      {timeline.data && <Timeline entries={timeline.data} onDelete={remove} />}
    </>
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
          text={`Delete ${name}? Their notes, scores, family contacts, work samples and the tasks about them are deleted too. You cannot get them back. Backups made before now still hold them.`}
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

/** Saved as she types. */
function EditDetails({ student, onDone }: { student: Student; onDone(): void }) {
  const { id, name, sortName, preferredName, pronunciation } = student;
  const form = useAsTyped({
    opened: { name, sortName, preferredName, pronunciation },
    target: id,
    send: (next, opened) => invoke('students:update', { id, ...namesToSave(next, opened) }),
    onDone,
  });
  const { typed, change } = form;
  return (
    <AsTypedForm form={form} className="narrow-form">
      <StudentNameFields typed={typed} onChange={change} />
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
    </AsTypedForm>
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
  const [asking, setAsking] = useState(false);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const stay = useKeepTyping(cancelButton);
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
  const discard = () =>
    void run(async () => {
      setAsking(false);
      await draft.drop();
      onCancel();
    });
  const cancel = () => (typed.title || typed.dueDate ? setAsking(true) : discard());

  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onEscape(cancel)} onFocus={stay.onFocus} noValidate>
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
      {asking && (
        <Question
          text="Discard this task? What you typed is lost."
          yes="Discard"
          no="Keep typing"
          onYes={discard}
          onNo={() => {
            setAsking(false);
            stay.back();
          }}
        />
      )}
      <div className="actions">
        <button type="button" ref={cancelButton} onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Add task
        </button>
      </div>
    </form>
  );
}
