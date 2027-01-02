import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { Contact } from '../../../../shared/contract/people';
import type { ContactMethod } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { useFormDraft, type Fields } from './useFormDraft';

export const METHOD_WORDS: Record<ContactMethod, string> = {
  phone: 'Phone',
  email: 'Email',
  'in-person': 'In person',
  message: 'Message',
  other: 'Other',
};

interface Typed {
  method: ContactMethod | null;
  topic: string;
  outcome: string;
  /** '' : today. */
  day: string;
}

const EMPTY: Typed = { method: null, topic: '', outcome: '', day: '' };

const toFields = ({ method, ...rest }: Typed): Fields => ({ method: method ?? '', ...rest });
const fromFields = (fields: Fields | null): Typed => ({
  ...EMPTY,
  ...fields,
  method: (fields?.method || null) as ContactMethod | null,
});

interface NewContactProps {
  studentId: string;
  onDone(): void;
  onAdded(id: string): void;
}

/** A new family contact. It is made when she saves it, and until then what she types is kept. */
export function NewContactForm(props: NewContactProps) {
  const { data, error } = useQuery('people:getDraft', { form: 'contact', studentId: props.studentId }, []);
  // The fields wait for what was kept, so that typing cannot take its place.
  return data === undefined ? <ErrorText text={error} /> : <NewContact {...props} kept={fromFields(data)} />;
}

function NewContact({ studentId, onDone, onAdded, kept }: NewContactProps & { kept: Typed }) {
  const [typed, setTyped] = useState(kept);
  const draft = useFormDraft('contact', studentId);
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const isEmpty = (each: Typed) => JSON.stringify(each) === JSON.stringify(EMPTY);

  const change = (next: Typed) => {
    setTyped(next);
    draft.keep(isEmpty(next) ? null : toFields(next));
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const { id } = await invoke('contacts:save', { id: null, studentId, ...typed });
      await draft.drop();
      onAdded(id);
      onDone();
    });
  };
  const discard = () =>
    void run(async () => {
      setAsking(false);
      await draft.drop();
      onDone();
    });
  const cancel = () => (isEmpty(typed) ? discard() : setAsking(true));

  return (
    <form className="people-note" aria-label="New family contact" onSubmit={save} onKeyDown={onEscape(cancel)} noValidate>
      <ContactFields typed={typed} onChange={change} dayHelp="Leave empty for today." />
      <ErrorText text={error ?? draft.error} />
      {asking && (
        <Question
          text="Discard this contact? What you typed is lost."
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
          Save contact
        </button>
      </div>
    </form>
  );
}

/** Changes a contact that is there. Each change is saved as it is typed. */
export function ContactEditor({ contact, onDone }: { contact: Contact; onDone(): void }) {
  const { id, studentId } = contact;
  const send = (typed: Typed) => invoke('contacts:save', { id, studentId, ...typed });
  const field = useAutoSave({
    value: JSON.stringify({
      method: contact.method,
      topic: contact.topic,
      outcome: contact.outcome,
      day: contact.day,
    }),
    target: id,
    // Without a topic, as while she types a new one, the contact stays as it was.
    save: (json) => {
      const typed = JSON.parse(json) as Typed;
      return typed.topic.trim() ? send(typed) : Promise.resolve();
    },
  });
  const typed = JSON.parse(field.text) as Typed;
  const { error, run } = useAction();

  const done = () =>
    void run(async () => {
      await send(typed);
      onDone();
    });

  return (
    <form
      className="people-note"
      aria-label="Edit family contact"
      onSubmit={(event) => {
        event.preventDefault();
        done();
      }}
      onKeyDown={onEscape(() => (typed.topic.trim() ? done() : onDone()))}
      noValidate
    >
      <ContactFields typed={typed} onChange={(next) => field.setText(JSON.stringify(next))} />
      <ErrorText text={error ?? field.error} />
      <div className="actions">
        <button type="submit" className="primary">
          Done
        </button>
      </div>
    </form>
  );
}

interface ContactFieldsProps {
  typed: Typed;
  onChange(next: Typed): void;
  dayHelp?: string;
}

// The limits are those of the main process, which counts in characters and so never refuses what fits here.
function ContactFields({ typed, onChange, dayHelp }: ContactFieldsProps): ReactNode {
  const methodId = useId();
  const outcomeId = useId();
  const change = (next: Partial<Typed>) => onChange({ ...typed, ...next });
  return (
    <>
      <div className="field">
        <label htmlFor={methodId}>How</label>
        <select
          id={methodId}
          value={typed.method ?? ''}
          onChange={(event) => change({ method: (event.target.value || null) as ContactMethod | null })}
        >
          <option value="">Not said</option>
          {Object.entries(METHOD_WORDS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </div>
      <Field
        label="What it was about"
        type="text"
        maxLength={200}
        autoFocus
        value={typed.topic}
        onChange={(topic) => change({ topic })}
      />
      <div className="field">
        <label htmlFor={outcomeId}>Outcome</label>
        <textarea
          id={outcomeId}
          rows={2}
          maxLength={5000}
          value={typed.outcome}
          onChange={(event) => change({ outcome: event.target.value })}
        />
      </div>
      <Field label="Day" type="date" help={dayHelp} value={typed.day} onChange={(day) => change({ day })} />
    </>
  );
}
