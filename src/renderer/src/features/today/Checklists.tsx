import { useCallback, useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from 'react';
import { Link, useLocation } from 'react-router';
import type { Checklist, ChecklistTemplate } from '../../../../shared/contract/today';
import type { RepeatRule } from '../../../../shared/content-formats';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { AskBeforeLeaving } from './AskBeforeLeaving';
import './style.css';

// 'day' is announced when the date changes, which can change when one is said to start.
const TABLES = ['checklist', 'checklist_template', 'school_date', 'day'];

/** Navigating to this screen with this state goes to one checklist. */
export const showChecklist = (templateId: string) => ({ checklist: templateId });

export function Checklists() {
  const { data, error } = useQuery('checklists:get', undefined, TABLES);
  const [adding, setAdding] = useState(false);
  const newButton = useRef<HTMLButtonElement>(null);
  const backToNew = useFocusLater(newButton);
  // The editors with something typed in them. More than one can be open.
  const [unsaved, setUnsaved] = useState<string[]>([]);
  const noteUnsaved = useCallback(
    (editor: string, isUnsaved: boolean) =>
      setUnsaved((all) => [...all.filter((other) => other !== editor), ...(isUnsaved ? [editor] : [])]),
    [],
  );

  return (
    <main className="screen checklists">
      <h1>Checklists</h1>
      <p>
        <Link to="/today">Back to Today</Link>
      </p>
      <button type="button" ref={newButton} aria-expanded={adding} onClick={() => setAdding(true)}>
        New checklist
      </button>
      {adding && (
        <TemplateEditor
          onUnsaved={noteUnsaved}
          onClose={() => {
            setAdding(false);
            backToNew();
          }}
        />
      )}
      <ErrorText text={error} />
      {data?.templates.map((template) => (
        <TemplateSection
          key={template.id}
          template={template}
          current={data.open.find((list) => list.templateId === template.id)}
          onUnsaved={noteUnsaved}
          onDeleted={backToNew}
        />
      ))}
      <AskBeforeLeaving unsaved={unsaved.length > 0} />
    </main>
  );
}

/** Gives a control focus once it is on the page again. */
function useFocusLater(target: RefObject<HTMLElement | null>): () => void {
  const [wanted, setWanted] = useState(false);
  useEffect(() => {
    if (!wanted) return;
    target.current?.focus();
    setWanted(false);
  }, [wanted, target]);
  return () => setWanted(true);
}

/** For the heading of a checklist. Also when the screen is open already. */
function useHeadingOnRequest(templateId: string): RefObject<HTMLHeadingElement | null> {
  const { state, key } = useLocation();
  const asked = (state as ReturnType<typeof showChecklist> | null)?.checklist === templateId;
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (!asked) return;
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView(); // to the top, so that its items are in sight too
  }, [asked, key]);
  return heading;
}

/** Tells the screen which editors have something typed and not saved. */
type NoteUnsaved = (editor: string, unsaved: boolean) => void;

interface TemplateSectionProps {
  template: ChecklistTemplate;
  current: Checklist | undefined;
  onUnsaved: NoteUnsaved;
  onDeleted(): void;
}

function TemplateSection({ template, current, onUnsaved, onDeleted }: TemplateSectionProps) {
  const { id, title, repeat, draft, active, waiting, again } = template;
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState<'start' | 'delete' | null>(null);
  const { error, run } = useAction();
  const headingId = useId();
  const heading = useHeadingOnRequest(id);
  const editButton = useRef<HTMLButtonElement>(null);
  const startButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const backToEdit = useFocusLater(editButton);
  const backToDelete = useFocusLater(deleteButton);
  // What she just chose, shown until the list says the same.
  const [chosen, setChosen] = useState<boolean | null>(null);
  useEffect(() => setChosen(null), [active]);

  const setActive = (next: boolean) =>
    run(async () => {
      setChosen(next);
      try {
        await invoke('checklists:setActive', { id, active: next });
      } catch (thrown) {
        setChosen(null);
        throw thrown;
      }
    });

  const startNow = () => run(() => invoke('checklists:startNow', { templateId: id }));
  const answerStart = () => {
    setAsking(null);
    startButton.current?.focus();
  };

  return (
    <section className="today-section checklist" aria-labelledby={headingId}>
      <h2 id={headingId} ref={heading} tabIndex={-1}>
        {title}
      </h2>
      {draft && <p className="draft">Draft, not yet verified by you.</p>}
      <p className="repeats">{describe(repeat)}</p>
      {repeat.kind !== 'manual' && (
        <label className="check">
          <input
            type="checkbox"
            checked={chosen ?? active}
            aria-describedby={headingId}
            onChange={(event) => void setActive(event.target.checked)}
          />
          Repeat automatically
        </label>
      )}
      {waiting && <Waiting {...waiting} />}
      {again && <Again {...again} />}
      <div className="controls">
        <button
          type="button"
          ref={startButton}
          onClick={() => (current?.items.some((item) => item.done) ? setAsking('start') : void startNow())}
        >
          Start now
        </button>
        <button type="button" ref={editButton} aria-expanded={editing} onClick={() => setEditing(true)}>
          Edit
        </button>
        <button type="button" ref={deleteButton} onClick={() => setAsking('delete')}>
          Delete
        </button>
      </div>
      {asking === 'start' && current && (
        <Question
          text={`Start a new one? The one in use, with ${progress(current)}, moves to Earlier.`}
          yes="Start a new one"
          no="Keep it"
          onYes={() => {
            answerStart();
            void startNow();
          }}
          onNo={answerStart}
        />
      )}
      {asking === 'delete' && (
        <div className="confirm">
          <p>Delete this checklist? The one in use and the earlier ones will no longer be shown.</p>
          <div className="controls">
            <button
              type="button"
              autoFocus
              onClick={() => {
                setAsking(null);
                backToDelete();
              }}
            >
              Keep it
            </button>
            <button
              type="button"
              onClick={() =>
                void run(async () => {
                  await invoke('checklists:deleteTemplate', { id });
                  onDeleted();
                })
              }
            >
              Delete checklist
            </button>
          </div>
        </div>
      )}
      <ErrorText text={error} />
      {editing && (
        <TemplateEditor
          template={template}
          onUnsaved={onUnsaved}
          onClose={() => {
            setEditing(false);
            backToEdit();
          }}
        />
      )}
      {current ? <Current list={current} title={title} /> : <TemplateItems items={template.items} />}
      <Earlier templateId={id} />
    </section>
  );
}

/** What is on it, while none is in use. */
function TemplateItems({ items }: { items: string[] }) {
  return (
    <details>
      <summary>What is on it</summary>
      <ul className="plain">
        {items.map((item, index) => (
          <li key={index}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

function Waiting({ next, passed }: { next: string | null; passed: boolean }) {
  if (next) return <p className="waiting">Starts next on {longDate(next)}.</p>;
  const settings = <Link to="/settings">Settings</Link>;
  return passed ? (
    <p className="waiting">
      Its date has passed. Use Start now, or add the next school dates in {settings}.
    </p>
  ) : (
    <p className="waiting">To start by itself, this needs your school dates. Add them in {settings}.</p>
  );
}

function Again({ next, atNextUnlock }: { next: string | null; atNextUnlock: boolean }) {
  if (atNextUnlock) return <p className="waiting">Starts again the next time you unlock the app.</p>;
  if (next) return <p className="waiting">Starts again on {longDate(next)}.</p>;
  return (
    <p className="waiting">
      To start again by itself, this needs your next school dates. Add them in <Link to="/settings">Settings</Link>.
    </p>
  );
}

function Current({ list, title }: { list: Checklist; title: string }) {
  // Said in one place for the whole checklist, which is there before there is anything to say.
  const [made, setMade] = useState('');
  return (
    <>
      <p className="started">
        {/* One that was started before a rename keeps its own name. */}
        {list.title !== title && `${list.title}. `}
        Started {longDate(list.startedOn)} · {progress(list)}
      </p>
      <ul className="items">
        {list.items.map((item) => (
          <Item key={item.id} item={item} onMade={setMade} />
        ))}
      </ul>
      <p role="status" className="help">
        {made}
      </p>
    </>
  );
}

function Item({ item, onMade }: { item: Checklist['items'][number]; onMade(text: string): void }) {
  const [chosen, setChosen] = useState<boolean | null>(null);
  const [making, setMaking] = useState(false);
  const { error, run } = useAction();
  const makeButton = useRef<HTMLButtonElement>(null);
  const backToMake = useFocusLater(makeButton);
  const done = chosen ?? item.done;
  useEffect(() => setChosen((current) => (current === item.done ? null : current)), [item]);

  const setDone = (next: boolean) =>
    run(async () => {
      setChosen(next);
      try {
        await invoke('checklists:setItemDone', { itemId: item.id, done: next });
      } catch (thrown) {
        setChosen(null);
        throw thrown;
      }
    });

  const close = () => {
    setMaking(false);
    backToMake();
  };

  return (
    <li>
      <div className="item">
        <label className={done ? 'done' : undefined}>
          <input type="checkbox" checked={done} onChange={(event) => void setDone(event.target.checked)} />
          <span>{item.text}</span>
        </label>
        <button
          type="button"
          ref={makeButton}
          aria-label={`Make a task: ${item.text}`}
          aria-expanded={making}
          onClick={() => setMaking(true)}
        >
          Make a task
        </button>
      </div>
      <ErrorText text={error} />
      {making && <NewTask itemId={item.id} onMade={onMade} onClose={close} />}
    </li>
  );
}

interface NewTaskProps {
  itemId: string;
  onMade(text: string): void;
  onClose(): void;
}

function NewTask({ itemId, onMade, onClose }: NewTaskProps) {
  const [dueDate, setDueDate] = useState('');
  const { error, run } = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      onMade(''); // so that the same words are announced again
      await invoke('checklists:makeTask', { itemId, dueDate: dueDate || null });
      onMade('Added to your tasks.');
      onClose();
    });
  };

  return (
    <form className="make-task" onSubmit={submit} onKeyDown={onEscape(onClose)}>
      <Field label="Due date (optional)" type="date" value={dueDate} onChange={setDueDate} autoFocus />
      <ErrorText text={error} />
      <div className="controls">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Add task
        </button>
      </div>
    </form>
  );
}

function Earlier({ templateId }: { templateId: string }) {
  const { data, error } = useQuery('checklists:history', { templateId }, ['checklist']);
  if (error) return <ErrorText text={error} />;
  if (!data?.length) return null;
  return (
    <details>
      <summary>Earlier</summary>
      {data.map((list) => (
        <div key={list.id}>
          <p className="started">
            {list.title}. Started {longDate(list.startedOn)} · {progress(list)}
          </p>
          <ul className="plain">
            {list.items.map((item) => (
              <li key={item.id}>
                {item.done ? 'Done' : 'Not done'}: {item.text}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </details>
  );
}

const KINDS: { kind: RepeatRule['kind']; label: string }[] = [
  { kind: 'weekly', label: 'Every week' },
  { kind: 'monthly', label: 'Every month' },
  { kind: 'grading-period', label: 'At the start of each grading period' },
  { kind: 'year-start', label: 'Two weeks before the first day of school' },
  { kind: 'year-end', label: 'Two weeks before the last day of school' },
  { kind: 'manual', label: 'Only when you start it' },
];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function describe(rule: RepeatRule): string {
  if (rule.kind === 'weekly') return `Every ${WEEKDAYS[rule.weekday]}`;
  if (rule.kind === 'monthly') return `Every month on day ${rule.day}`;
  return KINDS.find(({ kind }) => kind === rule.kind)!.label;
}

interface TemplateEditorProps {
  template?: ChecklistTemplate;
  onUnsaved: NoteUnsaved;
  onClose(): void;
}

/** The new checklist, or the template that is being changed. */
function TemplateEditor({ template, onUnsaved, onClose }: TemplateEditorProps) {
  const repeat = template?.repeat ?? { kind: 'weekly', weekday: 1 };
  const [title, setTitle] = useState(template?.title ?? '');
  const [kind, setKind] = useState(repeat.kind);
  const [weekday, setWeekday] = useState(repeat.kind === 'weekly' ? repeat.weekday : 1);
  const [day, setDay] = useState(String(repeat.kind === 'monthly' ? repeat.day : 1));
  const [items, setItems] = useState(template?.items.join('\n') ?? '');
  const { error, run } = useAction();
  const kindId = useId();
  const weekdayId = useId();
  const itemsId = useId();

  const rule = (): RepeatRule => {
    if (kind === 'weekly') return { kind, weekday };
    if (kind === 'monthly') return { kind, day: Number(day) };
    return { kind };
  };

  const editor = template?.id ?? 'new';
  const content = JSON.stringify([title, rule(), items]);
  const [opened] = useState(content);
  const changed = content !== opened;
  useEffect(() => {
    onUnsaved(editor, changed);
    return () => onUnsaved(editor, false);
  }, [editor, changed, onUnsaved]);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const dayOfMonth = Number(day);
      if (kind === 'monthly' && !(Number.isInteger(dayOfMonth) && dayOfMonth >= 1 && dayOfMonth <= 31)) {
        return 'Type a day of the month from 1 to 31.';
      }
      await invoke('checklists:saveTemplate', {
        id: template?.id ?? null,
        title,
        repeat: rule(),
        items: items.split('\n'),
      });
      onClose();
    });
  };

  return (
    <form
      className="template-editor"
      aria-label={template ? `Edit ${template.title}` : 'New checklist'}
      noValidate
      onSubmit={save}
      onKeyDown={onEscape(onClose)}
    >
      <Field label="Title" type="text" value={title} onChange={setTitle} autoFocus />
      <div className="field">
        <label htmlFor={kindId}>Repeats</label>
        <select id={kindId} value={kind} onChange={(event) => setKind(event.target.value as RepeatRule['kind'])}>
          {KINDS.map((choice) => (
            <option key={choice.kind} value={choice.kind}>
              {choice.label}
            </option>
          ))}
        </select>
      </div>
      {kind === 'weekly' && (
        <div className="field">
          <label htmlFor={weekdayId}>Day of the week</label>
          <select id={weekdayId} value={weekday} onChange={(event) => setWeekday(Number(event.target.value))}>
            {WEEKDAYS.map((name, index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </div>
      )}
      {kind === 'monthly' && (
        <Field label="Day of the month" type="number" min={1} max={31} value={day} onChange={setDay} />
      )}
      <div className="field">
        <label htmlFor={itemsId}>Items, one on each line</label>
        <textarea id={itemsId} rows={8} value={items} onChange={(event) => setItems(event.target.value)} />
      </div>
      {template && <p className="help">A checklist that is in use stays as it is. The next one has your changes.</p>}
      <ErrorText text={error} />
      <div className="actions">
        <button type="button" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Save
        </button>
      </div>
    </form>
  );
}

const onEscape = (close: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  event.preventDefault();
  close();
};

const progress = (list: Checklist) => `${list.items.filter((item) => item.done).length} of ${list.items.length} done`;

/** "Monday, January 4, 2027". A date has no time, so no time zone may move it. */
function longDate(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  });
}
