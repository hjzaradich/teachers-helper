import { useId, useRef, useState, type FormEvent } from 'react';
import type { Contact } from '../../../../shared/contract/people';
import type { ContactMethod } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { onEscape } from '../../on-escape';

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

interface ContactFormProps {
  studentId: string;
  /** Left out for a new one. */
  contact?: Contact;
  onDone(): void;
  /** For a new one, once she has saved it. */
  onAdded?(id: string): void;
}

/** A family contact, saved as she types it from the moment it says what it was about. */
export function ContactForm({ studentId, contact, onDone, onAdded }: ContactFormProps) {
  const id = useRef(contact?.id ?? null);
  const discarded = useRef(false);
  // One save at a time, so that a new contact has its id before the next change to it is sent.
  const last = useRef<Promise<unknown>>(Promise.resolve());
  const send = (typed: Typed) => {
    const next = last.current
      .catch(() => {})
      .then(async () => {
        if (discarded.current) return;
        id.current = (await invoke('contacts:save', { id: id.current, studentId, ...typed })).id;
      });
    last.current = next;
    return next;
  };
  const field = useAutoSave({
    value: JSON.stringify(
      contact ? { method: contact.method, topic: contact.topic, outcome: contact.outcome, day: contact.day } : EMPTY,
    ),
    target: contact?.id ?? studentId,
    save: (json) => {
      const typed = JSON.parse(json) as Typed;
      return typed.topic.trim() ? send(typed) : Promise.resolve();
    },
  });
  const typed = JSON.parse(field.text) as Typed;
  const change = (next: Partial<Typed>) => field.setText(JSON.stringify({ ...typed, ...next }));
  const [asking, setAsking] = useState(false);
  const { error, run } = useAction();
  const methodId = useId();
  const outcomeId = useId();

  const save = (event?: FormEvent) => {
    event?.preventDefault();
    void run(async () => {
      await send(typed);
      if (!contact) onAdded?.(id.current!);
      onDone();
    });
  };
  const discard = () =>
    void run(async () => {
      discarded.current = true;
      await last.current.catch(() => {});
      if (id.current) await invoke('contacts:delete', { id: id.current });
      onDone();
    });
  const cancel = () => (JSON.stringify(typed) === JSON.stringify(EMPTY) ? discard() : setAsking(true));
  // Closing an edit keeps it. Without a topic, the contact stays as it was.
  const close = () => (typed.topic.trim() ? save() : onDone());

  return (
    <form
      className="people-note"
      aria-label={contact ? 'Edit family contact' : 'New family contact'}
      onSubmit={save}
      onKeyDown={onEscape(contact ? close : cancel)}
      noValidate
    >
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
        <textarea id={outcomeId} rows={2} value={typed.outcome} onChange={(event) => change({ outcome: event.target.value })} />
      </div>
      <Field
        label="Day"
        type="date"
        help={contact ? undefined : 'Leave empty for today.'}
        value={typed.day}
        onChange={(day) => change({ day })}
      />
      <ErrorText text={error ?? field.error} />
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
        {!contact && (
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        )}
        <button type="submit" className="primary">
          {contact ? 'Done' : 'Save contact'}
        </button>
      </div>
    </form>
  );
}
