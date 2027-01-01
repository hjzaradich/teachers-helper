import { useEffect, useId, useRef, useState, type FormEvent, type RefObject } from 'react';
import type { Task } from '../../../shared/types';
import { invoke } from '../api';
import { ErrorText } from '../components/ErrorText';
import { Field } from '../components/Field';
import { useAction } from '../hooks/useAction';
import { useQuery } from '../hooks/useQuery';

export function Today() {
  const tasks = useQuery('tasks:list', undefined, ['task']);
  const newTask = useRef<HTMLInputElement>(null);
  const today = useToday();

  return (
    <main className="screen">
      <h1>Today</h1>
      <p className="date">{today}</p>
      <NewTask field={newTask} />
      <ErrorText text={tasks.error} />
      {tasks.data?.length === 0 && <p className="help">No tasks yet. Type one above and press Enter.</p>}
      {tasks.data && tasks.data.length > 0 && (
        <ul className="tasks">
          {tasks.data.map((task) => (
            // The Delete button goes with its task, so focus needs somewhere to go.
            <TaskRow key={task.id} task={task} onDeleted={() => newTask.current?.focus()} />
          ))}
        </ul>
      )}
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

function TaskRow({ task, onDeleted }: { task: Task; onDeleted(): void }) {
  // What she just chose, shown until the list says the same.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { error, run } = useAction();
  const dueId = useId();
  const done = chosen ?? task.done;

  useEffect(() => setChosen((current) => (current === task.done ? null : current)), [task]);

  const setDone = (next: boolean) =>
    run(async () => {
      setChosen(next);
      try {
        await invoke('tasks:setDone', { id: task.id, done: next });
      } catch (thrown) {
        setChosen(null);
        throw thrown;
      }
    });

  const remove = () =>
    run(async () => {
      await invoke('tasks:delete', { id: task.id });
      onDeleted();
    });

  return (
    <li>
      <div className="task">
        <label className={done ? 'done' : undefined}>
          <input
            type="checkbox"
            checked={done}
            aria-describedby={task.dueDate ? dueId : undefined}
            onChange={(event) => void setDone(event.target.checked)}
          />
          <span>{task.title}</span>
        </label>
        {task.dueDate && (
          <span className="due" id={dueId}>
            Due {shortDate(task.dueDate)}
          </span>
        )}
        <button type="button" aria-label={`Delete ${task.title}`} onClick={() => void remove()}>
          Delete
        </button>
      </div>
      <ErrorText text={error} />
    </li>
  );
}

/** "Jan 9", with the year if it is not this one. */
function shortDate(date: string): string {
  const thisYear = date.startsWith(`${new Date().getFullYear()}-`);
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: thisYear ? undefined : 'numeric',
    timeZone: 'UTC', // the date has no time, so no time zone may move it
  });
}
