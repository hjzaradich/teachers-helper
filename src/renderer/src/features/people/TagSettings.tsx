import { useId, useState, type FormEvent } from 'react';
import type { Tag, Tone } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useAutoSave } from '../../hooks/useAutoSave';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
import { useFormDraft, type Fields } from './useFormDraft';
import './style.css';

const TONE_WORDS: Record<Tone, string> = { positive: 'Good news', neutral: 'Neutral', corrective: 'A worry' };

export function TagSettings() {
  const { data: tags = [], error } = useQuery('tags:list', undefined, ['tag']);
  return (
    <section className="panel">
      <h2>Tags</h2>
      <p className="help">A note can carry one. A note tagged as a worry is never put on a conference sheet.</p>
      <ul className="people-list" aria-label="Tags">
        {tags.map((tag) => (
          <TagRow key={tag.id} tag={tag} />
        ))}
      </ul>
      <NewTag />
      <ErrorText text={error} />
    </section>
  );
}

function TagRow({ tag: { id, name, tone } }: { tag: Tag }) {
  const [step, setStep] = useState<'idle' | 'changing' | 'deleting'>('idle');
  const { error, run } = useAction();
  const close = () => setStep('idle');
  return (
    <li>
      {step === 'changing' ? (
        <TagEditor tag={{ id, name, tone }} onDone={close} />
      ) : (
        <div className="people-row">
          <span className="people-name">{name}</span>
          <span className="people-quiet">{TONE_WORDS[tone]}</span>
          <button type="button" aria-label={`Change ${name}`} onClick={() => setStep('changing')}>
            Change
          </button>
          <button type="button" aria-label={`Delete ${name}`} onClick={() => setStep('deleting')}>
            Delete
          </button>
        </div>
      )}
      {step === 'deleting' && (
        <Question
          text={`Delete the tag “${name}”? Its notes stay, without a tag.`}
          yes="Delete tag"
          no="Keep it"
          onYes={() => void run(() => invoke('tags:delete', { id }))}
          onNo={close}
        />
      )}
      <ErrorText text={error} />
    </li>
  );
}

/** Saved as she types. */
function TagEditor({ tag, onDone }: { tag: Tag; onDone(): void }) {
  // Kept while the name is empty.
  const [opened] = useState(tag);
  const send = ({ name, tone }: Omit<Tag, 'id'>) =>
    invoke('tags:save', { id: opened.id, name: name.trim() ? name : opened.name, tone });
  const field = useAutoSave({
    value: JSON.stringify({ name: opened.name, tone: opened.tone }),
    target: opened.id,
    save: (json) => send(JSON.parse(json) as Omit<Tag, 'id'>),
  });
  const typed = JSON.parse(field.text) as Omit<Tag, 'id'>;
  const change = (next: Partial<Omit<Tag, 'id'>>) => field.setText(JSON.stringify({ ...typed, ...next }));
  const { error, run } = useAction();
  const done = () =>
    void run(async () => {
      await send(typed);
      onDone();
    });

  return (
    <form
      className="narrow-form"
      onSubmit={(event) => {
        event.preventDefault();
        done();
      }}
      onKeyDown={onEscape(done)}
      noValidate
    >
      <TagFields label="Name of the tag" autoFocus {...typed} onChange={change} />
      {!typed.name.trim() && (
        <p className="help" role="status">
          Type a name. An empty name is not saved.
        </p>
      )}
      <ErrorText text={error ?? field.error} />
      <div className="actions">
        <button type="submit">Done</button>
      </div>
    </form>
  );
}

function NewTag() {
  const { data, error } = useQuery('people:getDraft', { form: 'tag', studentId: null }, []);
  // The fields wait for what was kept, so that typing cannot take its place.
  return data === undefined ? <ErrorText text={error} /> : <NewTagForm kept={data} />;
}

const NO_TAG: Omit<Tag, 'id'> = { name: '', tone: 'neutral' };

function NewTagForm({ kept }: { kept: Fields | null }) {
  const [typed, setTyped] = useState({ ...NO_TAG, ...(kept as Partial<Omit<Tag, 'id'>>) });
  const draft = useFormDraft('tag', null);
  const { error, run } = useAction();
  const change = (next: Partial<Omit<Tag, 'id'>>) => {
    const all = { ...typed, ...next };
    setTyped(all);
    draft.keep(all.name || all.tone !== NO_TAG.tone ? all : null);
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await invoke('tags:save', { id: null, ...typed });
      await draft.drop();
      setTyped(NO_TAG);
    });
  };
  return (
    <form className="narrow-form" onSubmit={save} noValidate>
      <TagFields label="New tag" {...typed} onChange={change} />
      <ErrorText text={error ?? draft.error} />
      <div className="actions">
        <button type="submit">Add tag</button>
      </div>
    </form>
  );
}

interface TagFieldsProps extends Omit<Tag, 'id'> {
  label: string;
  autoFocus?: boolean;
  onChange(next: Partial<Omit<Tag, 'id'>>): void;
}

function TagFields({ label, autoFocus, name, tone, onChange }: TagFieldsProps) {
  const toneId = useId();
  return (
    <>
      <Field
        label={label}
        type="text"
        maxLength={40}
        autoFocus={autoFocus}
        value={name}
        onChange={(value) => onChange({ name: value })}
      />
      <div className="field">
        <label htmlFor={toneId}>Tone</label>
        <select id={toneId} value={tone} onChange={(event) => onChange({ tone: event.target.value as Tone })}>
          {Object.entries(TONE_WORDS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}
