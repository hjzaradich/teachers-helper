import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Note } from '../../../../shared/contract/people';
import type { NoteSource } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import './style.css';

export interface NoteFormProps {
  studentId: string;
  source: NoteSource;
  /** Saved or discarded: the form is done with. */
  onDone(): void;
  onSaved?(note: Note): void;
}

/** What is in the fields of a note. */
interface Typed {
  text: string;
  tagId: string | null;
}

const EMPTY: Typed = { text: '', tagId: null };

/**
 * Where a new note is written, wherever that is. What is typed and not saved is kept for the student,
 * and comes back with the form.
 */
export function NoteForm(props: NoteFormProps) {
  // A new form for each student, so that what one holds can never pass for another's.
  return <WithDraft key={props.studentId} {...props} />;
}

// The fields wait for what was kept, so that typing cannot take its place.
function WithDraft(props: NoteFormProps) {
  const { data, error } = useQuery('notes:getDraft', { studentId: props.studentId }, []);
  return data === undefined ? <ErrorText text={error} /> : <NewNote {...props} kept={data ?? EMPTY} />;
}

function NewNote({ studentId, source, onDone, onSaved, kept }: NoteFormProps & { kept: Typed }) {
  // While the note is being saved, so that a draft save still on its way does not bring it back.
  const held = useRef(false);
  const draft = useAutoSave({
    value: JSON.stringify(kept),
    target: studentId,
    save: (json) =>
      held.current ? Promise.resolve() : invoke('notes:setDraft', { studentId, ...(JSON.parse(json) as Typed) }),
  });
  const typed = JSON.parse(draft.text) as Typed;
  const change = (next: Typed) => draft.setText(JSON.stringify(next));
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      held.current = true;
      const note = await invoke('notes:add', { studentId, source, ...typed }).catch((thrown: unknown) => {
        held.current = false;
        change(typed);
        throw thrown;
      });
      // Takes the place of whatever still waits to be saved.
      change(EMPTY);
      held.current = false;
      onSaved?.(note);
      onDone();
    });
  };
  const discard = () => {
    change(EMPTY);
    onDone();
  };
  const cancel = () => (typed.text ? setAsking(true) : discard());

  return (
    <form className="people-note" aria-label="New note" onSubmit={save} onKeyDown={onEscape(cancel)}>
      <NoteFields typed={typed} onChange={change} />
      <ErrorText text={error ?? draft.error} />
      {asking && (
        <Question
          text="Discard this note? What you typed is lost."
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
          Save note
        </button>
      </div>
    </form>
  );
}

/** Changes a note that is there. Each change is saved as it is typed. */
export function NoteEditor({ note, onDone }: { note: Note; onDone(): void }) {
  // What it said when she began, for Cancel.
  const [before] = useState<Typed>({ text: note.text, tagId: note.tag?.id ?? null });
  const field = useAutoSave({
    value: JSON.stringify(before),
    target: note.id,
    // While the field is empty, as when she starts over, the note keeps what it said.
    save: (json) => {
      const next = JSON.parse(json) as Typed;
      return next.text.trim() ? invoke('notes:update', { id: note.id, ...next }) : Promise.resolve();
    },
  });
  const typed = JSON.parse(field.text) as Typed;
  const change = (next: Typed) => field.setText(JSON.stringify(next));
  const { error, run } = useAction();

  const keep = (what: Typed) =>
    void run(async () => {
      await invoke('notes:update', { id: note.id, ...what });
      onDone();
    });
  const cancel = () => {
    change(before); // takes the place of whatever still waits to be saved
    keep(before);
  };

  return (
    <form
      className="people-note"
      aria-label="Edit note"
      onSubmit={(event) => {
        event.preventDefault();
        keep(typed);
      }}
      onKeyDown={onEscape(cancel)}
    >
      <NoteFields typed={typed} onChange={change} />
      <ErrorText text={error ?? field.error} />
      <div className="actions">
        <button type="button" onClick={cancel}>
          Cancel
        </button>
        <button type="submit" className="primary">
          Done
        </button>
      </div>
    </form>
  );
}

/** The text and the tags. Keys 1 to 9 choose a tag while the text is empty, and ⌘Enter sends the form. */
function NoteFields({ typed, onChange }: { typed: Typed; onChange(next: Typed): void }) {
  const { data: tags = [], error } = useQuery('tags:list', undefined, ['tag']);
  const toggle = (tagId: string) => onChange({ ...typed, tagId: typed.tagId === tagId ? null : tagId });

  // From the text and from the tag buttons.
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key === 'Enter') {
      event.preventDefault();
      event.currentTarget.closest('form')?.requestSubmit();
      return;
    }
    const tag = !typed.text && !command && !event.altKey && /^[1-9]$/.test(event.key) && tags[Number(event.key) - 1];
    if (tag) {
      event.preventDefault();
      toggle(tag.id);
    }
  };

  return (
    <div onKeyDown={onKeyDown}>
      <label className="field">
        Note
        <textarea
          rows={3}
          autoFocus
          maxLength={5000}
          value={typed.text}
          // After what is there already, as when she comes back to a note she had started.
          onFocus={({ currentTarget: field }) => field.setSelectionRange(field.value.length, field.value.length)}
          onChange={(event) => onChange({ ...typed, text: event.target.value })}
        />
      </label>
      <div className="people-tags" role="group" aria-label="Tag">
        {tags.map((tag, i) => (
          <button key={tag.id} type="button" aria-pressed={typed.tagId === tag.id} onClick={() => toggle(tag.id)}>
            {i < 9 && <kbd aria-hidden="true">{i + 1}</kbd>} {tag.name}
          </button>
        ))}
      </div>
      <p className="help">Write what you saw. Leave out health, accommodations and discipline.</p>
      <ErrorText text={error} />
    </div>
  );
}
