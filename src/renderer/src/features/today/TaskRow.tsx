import { useEffect, useId, useState, type ReactNode } from 'react';
import type { Task } from '../../../../shared/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useAction } from '../../hooks/useAction';

interface TaskRowProps {
  task: Task;
  /** In Lab prep, the weekday and the lab come first. */
  prep?: boolean;
  /** The editor, while it is open. */
  editor: ReactNode;
  onToggleEditor(): void;
}

/** One task. `data-task` and `data-control` let focus follow it from one list to another. */
export function TaskRow({ task, prep, editor, onToggleEditor }: TaskRowProps) {
  // What she just chose, shown until the list says the same.
  const [chosen, setChosen] = useState<boolean | null>(null);
  const { error, run } = useAction();
  const dueId = useId();
  const done = chosen ?? task.done;
  const name = prep && task.link?.kind === 'lab' ? `${task.link.title}: ${task.title}` : task.title;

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
  const remove = () => run(() => invoke('tasks:delete', { id: task.id }));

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
          <span className="weekday" id={dueId} title={task.dueDate ? `Due ${shortDate(task.dueDate)}` : undefined}>
            {task.dueDate && weekday(task.dueDate)}
          </span>
        )}
        <button type="button" className="task-title" data-control="title" aria-expanded={!!editor} onClick={onToggleEditor}>
          {name}
        </button>
        {!prep && task.dueDate && (
          <span className="due" id={dueId}>
            Due {shortDate(task.dueDate)}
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
        <button type="button" data-control="delete" aria-label={`Delete ${task.title}`} onClick={() => void remove()}>
          Delete
        </button>
      </div>
      <ErrorText text={error} />
      {editor}
    </li>
  );
}

// A date has no time, so no time zone may move it.
const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { ...options, timeZone: 'UTC' });

/** "Jan 9", with the year if it is not this one. */
function shortDate(date: string): string {
  const thisYear = date.startsWith(`${new Date().getFullYear()}-`);
  return format(date, { month: 'short', day: 'numeric', year: thisYear ? undefined : 'numeric' });
}

/** "Thu" */
const weekday = (date: string) => format(date, { weekday: 'short' });
