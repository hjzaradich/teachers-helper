import { useEffect, useId, useRef, type FormEvent, type KeyboardEvent } from 'react';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import type { Task } from '../../../../shared/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';

/**
 * What is in the editor. Today keeps it, because the task can move to another list while she types,
 * as at midnight, and the editor is then made anew.
 */
export interface Draft {
  /** The task as it was when the editor opened. */
  from: Task;
  title: string;
  /** YYYY-MM-DD, or empty. */
  dueDate: string;
  notes: string;
  /** 'unit:<id>', 'lab:<id>', or empty. */
  link: string;
}

const linkValue = (link: Task['link']) => (link ? `${link.kind}:${link.id}` : '');

export const draftOf = (task: Task): Draft => ({
  from: task,
  title: task.title,
  dueDate: task.dueDate ?? '',
  notes: task.notes,
  link: linkValue(task.link),
});

/** Only what she changed, so that saving undoes nothing that happened in the meantime. */
function changes({ from, title, dueDate, notes, link }: Draft): Omit<IpcInvoke['tasks:update'][0], 'id'> {
  const opened = draftOf(from);
  const [kind, ...id] = link.split(':');
  return {
    ...(title !== opened.title && { title }),
    ...(dueDate !== opened.dueDate && { dueDate: dueDate || null }),
    ...(notes !== opened.notes && { notes }),
    ...(link !== opened.link && { link: link ? { kind: kind as 'unit' | 'lab', id: id.join(':') } : null }),
  };
}

interface TaskEditorProps {
  draft: Draft;
  /** True when she has just opened it. Made anew in another list, it leaves focus alone. */
  takeFocus: boolean;
  onFocused(): void;
  onChange(draft: Draft): void;
  onClose(): void;
}

export function TaskEditor({ draft, takeFocus, onFocused, onChange, onClose }: TaskEditorProps) {
  const title = useRef<HTMLInputElement>(null);
  const { error, run } = useAction();
  const notesId = useId();
  const linkId = useId();
  const errorId = useId();

  useEffect(() => {
    if (!takeFocus) return;
    title.current?.focus();
    onFocused();
  }, [takeFocus, onFocused]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const patch = changes(draft);
      if (Object.keys(patch).length > 0) await invoke('tasks:update', { id: draft.from.id, ...patch });
      onClose();
    });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    event.preventDefault();
    onClose();
  };

  return (
    <form className="task-editor" aria-label={`Edit ${draft.from.title}`} onSubmit={save} onKeyDown={onKeyDown}>
      <Field
        label="Title"
        type="text"
        ref={title}
        data-control="edit-title"
        value={draft.title}
        errorId={error ? errorId : undefined}
        onChange={(value) => onChange({ ...draft, title: value })}
      />
      <Field
        label="Due date"
        type="date"
        data-control="edit-due"
        value={draft.dueDate}
        onChange={(value) => onChange({ ...draft, dueDate: value })}
      />
      <div className="field">
        <label htmlFor={notesId}>Notes</label>
        <textarea
          id={notesId}
          data-control="edit-notes"
          rows={3}
          value={draft.notes}
          onChange={(event) => onChange({ ...draft, notes: event.target.value })}
        />
      </div>
      <div className="field">
        <label htmlFor={linkId}>Unit or lab</label>
        <LinkChoice id={linkId} draft={draft} onChange={(link) => onChange({ ...draft, link })} />
      </div>
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button type="button" data-control="cancel" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary" data-control="save">
          Save
        </button>
      </div>
    </form>
  );
}

function LinkChoice({ id, draft, onChange }: { id: string; draft: Draft; onChange(link: string): void }) {
  // A list that cannot be had is left out. Its error is not hers to do anything about here.
  const library = useQuery('library:get', undefined, ['course', 'unit']);
  const labs = useQuery('labs:list', undefined, ['lab', 'unit']);
  const units = (library.data?.courses ?? []).flatMap((course) =>
    course.units.map((unit) => ({ value: `unit:${unit.id}`, label: `${course.name}: ${unit.name}` })),
  );
  const labChoices = (labs.data ?? []).map((lab) => ({ value: `lab:${lab.id}`, label: lab.title }));
  // The link the task has is always there to choose, also while its list is not.
  const current = draft.from.link;
  const listed = [...units, ...labChoices].some((choice) => choice.value === linkValue(current));

  return (
    <select id={id} data-control="edit-link" value={draft.link} onChange={(event) => onChange(event.target.value)}>
      <option value="">None</option>
      {current && !listed && <option value={linkValue(current)}>{current.title}</option>}
      <Group label="Units" choices={units} />
      <Group label="Labs" choices={labChoices} />
    </select>
  );
}

function Group({ label, choices }: { label: string; choices: { value: string; label: string }[] }) {
  return (
    choices.length > 0 && (
      <optgroup label={label}>
        {choices.map((choice) => (
          <option key={choice.value} value={choice.value}>
            {choice.label}
          </option>
        ))}
      </optgroup>
    )
  );
}
