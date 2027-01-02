import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Note } from '../../../../shared/contract/people';
import { LEAVE_OUT } from '../../../../shared/people/leave-out';
import type { NoteSource } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { AsTypedForm, useAsTyped } from './AsTypedForm';
import { useKeepTyping } from './useKeepTyping';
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
  const cancelButton = useRef<HTMLButtonElement>(null);
  const stay = useKeepTyping(cancelButton);
  // A save can end after the form has gone, such as when she has turned to another student meanwhile.
  const onPage = useRef(true);
  useEffect(() => {
    onPage.current = true;
    return () => void (onPage.current = false);
  }, []);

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
      // The caller would act on what is open now, which may be the form of the next student.
      if (!onPage.current) return;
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
    <form
      className="people-note"
      aria-label="New note"
      onSubmit={save}
      onKeyDown={onEscape(cancel)}
      onFocus={stay.onFocus}
    >
      <NoteFields typed={typed} onChange={change} />
      <ErrorText text={error ?? draft.error} />
      {asking && (
        <Question
          text="Discard this note? What you typed is lost."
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
          Save note
        </button>
      </div>
    </form>
  );
}

/** Changes a note that is there. Each change is saved as it is typed. */
export function NoteEditor({ note, onDone }: { note: Note; onDone(): void }) {
  const send = (typed: Typed) => invoke('notes:update', { id: note.id, ...typed });
  const form = useAsTyped<Typed>({
    opened: { text: note.text, tagId: note.tag?.id ?? null },
    target: note.id,
    send,
    // While the field is empty, as when she starts over, the note keeps what it said.
    autoSend: (typed) => (typed.text.trim() ? send(typed) : Promise.resolve()),
    onDone,
  });
  return (
    <AsTypedForm form={form} className="people-note" label="Edit note">
      <NoteFields typed={form.typed} onChange={form.change} />
    </AsTypedForm>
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
      <p className="help">Write what you saw. {LEAVE_OUT}</p>
      <ErrorText text={error} />
    </div>
  );
}
