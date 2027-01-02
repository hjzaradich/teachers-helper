import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Link } from 'react-router';
import type { TodayView } from '../../../shared/contract/today';
import type { Task } from '../../../shared/types';
import { invoke } from '../api';
import { ErrorText } from '../components/ErrorText';
import { Field } from '../components/Field';
import { PracticeNote } from '../components/PracticeNote';
import { AskBeforeLeaving } from '../features/today/AskBeforeLeaving';
import { showChecklist } from '../features/today/Checklists';
import { KeepFocus } from '../features/today/KeepFocus';
import { draftOf, isChanged, TaskEditor, type Draft } from '../features/today/TaskEditor';
import { TaskRow } from '../features/today/TaskRow';
import { useAction } from '../hooks/useAction';
import { useQuery } from '../hooks/useQuery';
import '../features/today/style.css';

// 'day' is announced when the date changes. A backup is in no table, so it has an event of its own.
const TABLES = ['task', 'lab', 'unit', 'checklist', 'school_answer', 'claude_draft', 'day'];

export function Today() {
  const { data: view, error } = useQuery('today:get', undefined, TABLES, 'backup:changed');
  const newTask = useRef<HTMLInputElement>(null);
  const today = useToday();

  return (
    <main className="screen">
      <h1>Today</h1>
      <p className="date">{today}</p>
      {view?.backup && (
        <p className="backup-warning">
          <Link to="/settings">
            {view.backup.lastOkAt ? 'The last backup is more than three days old.' : 'The last backup did not work.'}
          </Link>
        </p>
      )}
      <NewTask field={newTask} />
      <ErrorText text={error} />
      {view && <Lists view={view} newTask={newTask} />}
    </main>
  );
}

/** "Friday, January 8", kept right while the window stays open. */
function useToday(): string {
  const [today, setToday] = useState(longDate);
  useEffect(() => {
    const check = () => setToday(longDate()); // the same text again changes nothing
    const timer = setInterval(check, 60_000);
    window.addEventListener('focus', check); // timers stand still while the Mac sleeps
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, []);
  return today;
}

const longDate = () => new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

function NewTask({ field }: { field: RefObject<HTMLInputElement | null> }) {
  const [title, setTitle] = useState('');
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (title.trim() === '') return;
    void run(async () => {
      setTitle(''); // at once, so that she can go on typing
      try {
        await invoke('tasks:add', { title });
      } catch (thrown) {
        setTitle((typedSince) => typedSince || title);
        throw thrown;
      }
    });
  };

  return (
    <form onSubmit={submit}>
      <Field
        label="New task"
        type="text"
        ref={field}
        value={title}
        onChange={setTitle}
        errorId={error ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
    </form>
  );
}

function Lists({ view, newTask }: { view: TodayView; newTask: RefObject<HTMLInputElement | null> }) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // A new object each time, so that asking twice in one moment still counts as asking again.
  const [opening, setOpening] = useState<{ id: string } | null>(null);
  const [showDone, setShowDone] = useState(false);
  const focused = useCallback((asked: object) => setOpening((now) => (now === asked ? null : now)), []);
  const { today, topThree, due, prep, later, done, checklists, school, drafts: fromClaude } = view;

  const setDraft = (id: string, draft: Draft | null) =>
    setDrafts((all) => {
      const next = { ...all };
      if (draft) next[id] = draft;
      else delete next[id];
      return next;
    });

  const rows = (tasks: Task[], isPrep = false) => (
    <ul className="tasks">
      {tasks.map((task) => {
        const draft = drafts[task.id];
        return (
          <TaskRow
            key={task.id}
            task={task}
            today={today}
            prep={isPrep}
            onToggleEditor={() => {
              // What she has typed is only thrown away by Cancel or Escape.
              const close = draft !== undefined && !isChanged(draft);
              if (close) setDraft(task.id, null);
              else if (!draft) setDraft(task.id, draftOf(task));
              setOpening(close ? null : { id: task.id }); // opened or not, focus goes into it
            }}
            editor={
              draft && (
                <TaskEditor
                  draft={draft}
                  takeFocus={opening?.id === task.id ? opening : null}
                  onFocused={focused}
                  onChange={(next) => setDraft(task.id, next)}
                  onClose={() => setDraft(task.id, null)}
                />
              )
            }
          />
        );
      })}
    </ul>
  );

  const shown = [topThree, due, prep, later, done].flat();
  const none = shown.length === 0;
  const madeUp = shown.some((task) => task.link?.practice && (showDone || !task.done));
  // Not of a task that is gone.
  const unsaved = shown.some(({ id }) => drafts[id] && isChanged(drafts[id]));

  return (
    <KeepFocus done={done.map((task) => task.id)} otherwise={newTask}>
      <>
        {madeUp && <PracticeNote />}
        {none && <p className="help">No tasks yet. Type one above and press Enter.</p>}
        <Section title="Top three">
          {topThree.length > 0 ? rows(topThree) : <p className="help">Star a task to keep it here.</p>}
        </Section>
        {due.length > 0 && <Section title="Due">{rows(due)}</Section>}
        {prep.length > 0 && <Section title="Lab prep">{rows(prep, true)}</Section>}
        <Checklists checklists={checklists} school={school} />
        {fromClaude > 0 && (
          <p className="today-section">
            <Link to="/claude-drafts">
              {fromClaude === 1 ? '1 draft from Claude is waiting' : `${fromClaude} drafts from Claude are waiting`}
            </Link>
          </p>
        )}
        {later.length > 0 && <Section title="All other tasks">{rows(later)}</Section>}
        {done.length > 0 && (
          <section className="today-section" aria-label="Done">
            <h2>
              <button type="button" data-control="done-toggle" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
                <span aria-hidden="true">{showDone ? '▾' : '▸'}</span> Done
              </button>
            </h2>
            {showDone && rows(done)}
          </section>
        )}
        <AskBeforeLeaving unsaved={unsaved} />
      </>
    </KeepFocus>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="today-section" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      {children}
    </section>
  );
}

// Always there, as the way to the checklists screen.
function Checklists({ checklists, school }: Pick<TodayView, 'checklists' | 'school'>) {
  const rows = checklists.map(({ templateId, ...list }) => ({
    ...list,
    to: '/today/checklists',
    state: templateId === null ? null : showChecklist(templateId),
  }));
  if (school.answered < school.total) {
    rows.push({ id: 'school', title: 'New school', done: school.answered, total: school.total, to: '/school-setup', state: null });
  }
  return (
    <Section title="Checklists">
      {rows.length > 0 && (
        <ul className="progress">
          {rows.map(({ id, to, state, title, done, total }) => (
            <li key={id}>
              <Link to={to} state={state}>
                <span>{title}</span>{' '}
                <span className="count">
                  {done} of {total}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Link to="/today/checklists">All checklists</Link>
    </Section>
  );
}
