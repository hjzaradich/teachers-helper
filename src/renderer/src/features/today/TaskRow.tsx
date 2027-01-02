import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router';
import { addDays } from '../../../../shared/dates';
import type { Task, TaskLink } from '../../../../shared/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';

interface TaskRowProps {
  task: Task;
  /** The day the list is for, as YYYY-MM-DD. */
  today: string;
  /** In Lab prep, the day and the lab come first. */
  prep?: boolean;
  /** The editor, while it is open. */
  editor: ReactNode;
  onToggleEditor(): void;
}

/** One task. `data-task` and `data-control` let focus follow it from one list to another. */
export function TaskRow({ task, today, prep, editor, onToggleEditor }: TaskRowProps) {
  // What she just chose, shown until the list says the same.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { error, run } = useAction();
  const dueId = useId();
  const done = chosen ?? task.done;
  const labFirst = prep && task.link?.kind === 'lab';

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

  const toggleStar = () => run(() => invoke('tasks:setStarred', { id: task.id, starred: !task.starred }));
  const [asking, setAsking] = useState(false);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const remove = () => run(() => invoke('tasks:delete', { id: task.id }));
  const answer = () => {
    setAsking(false);
    deleteButton.current?.focus();
  };

  return (
    <li data-task={task.id}>
      <div className={done ? 'task done' : 'task'}>
        <input
          type="checkbox"
          data-control="done"
          aria-label={task.title}
          aria-describedby={task.dueDate ? dueId : undefined}
          checked={done}
          onChange={(event) => void setDone(event.target.checked)}
        />
        {prep && (
          <span className="weekday" id={dueId} title={task.dueDate ? `Due ${shortDate(task.dueDate, today)}` : undefined}>
            {task.dueDate && prepDay(task.dueDate, today)}
          </span>
        )}
        <div className="task-text">
          {task.link && labFirst && (
            <div className="task-about">
              <AboutLink link={task.link} />:{' '}
            </div>
          )}
          <button type="button" className="task-title" data-control="title" aria-expanded={!!editor} onClick={onToggleEditor}>
            {task.title}
          </button>
          {task.link && !labFirst && (
            <div className="task-about">
              <AboutLink link={task.link} />
            </div>
          )}
        </div>
        {!prep && task.dueDate && (
          <span className="due" id={dueId}>
            Due {shortDate(task.dueDate, today)}
          </span>
        )}
        {!task.done && (
          <button
            type="button"
            className="star"
            data-control="star"
            aria-label={`Star ${task.title}`}
            aria-pressed={task.starred}
            onClick={() => void toggleStar()}
          >
            <span aria-hidden="true">{task.starred ? '★' : '☆'}</span>
          </button>
        )}
        <button
          type="button"
          ref={deleteButton}
          data-control="delete"
          aria-label={`Delete ${task.title}`}
          onClick={() => (task.notes.trim() === '' ? void remove() : setAsking(true))}
        >
          Delete
        </button>
      </div>
      {asking && (
        <Question
          text={`Delete “${task.title}”? Its notes go too. You cannot get them back.`}
          yes="Delete task"
          no="Keep it"
          onYes={() => {
            answer();
            void remove();
          }}
          onNo={answer}
        />
      )}
      <ErrorText text={error} />
      {editor}
    </li>
  );
}

/** Opens the unit, lab or student that the task is about. */
function AboutLink({ link: { kind, id, title } }: { link: TaskLink }) {
  const places = { unit: '/teaching/units', lab: '/teaching/labs', student: '/classes/students' };
  return (
    <Link data-control="link" to={`${places[kind]}/${id}`}>
      {title}
    </Link>
  );
}

// A date has no time, so no time zone may move it.
const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

/** "Jan 9", with the year if it is not this one. */
function shortDate(date: string, today: string): string {
  const thisYear = date.slice(0, 4) === today.slice(0, 4);
  return format(date, { month: 'short', day: 'numeric', year: thisYear ? undefined : 'numeric' });
}

/** "Thu" from today to six days ahead, where it can only mean one day. Otherwise the date. */
function prepDay(date: string, today: string): string {
  if (date < today) return `Overdue, ${shortDate(date, today)}`;
  return date <= addDays(today, 6) ? format(date, { weekday: 'short' }) : shortDate(date, today);
}
