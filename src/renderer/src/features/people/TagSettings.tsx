import { useId, useState, type FormEvent } from 'react';
import type { Tag, Tone } from '../../../../shared/people/types';
import { invoke } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { Question } from '../../components/Question';
import { useAction } from '../../hooks/useAction';
import { useQuery } from '../../hooks/useQuery';
import { onEscape } from '../../on-escape';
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
      <TagForm />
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
        <TagForm tag={{ id, name, tone }} onDone={close} />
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

/** Changes `tag`, or without one adds a tag. */
function TagForm({ tag, onDone }: { tag?: Tag; onDone?(): void }) {
  const [name, setName] = useState(tag?.name ?? '');
  const [tone, setTone] = useState<Tone>(tag?.tone ?? 'neutral');
  const { error, run } = useAction();
  const toneId = useId();
  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await invoke('tags:save', { id: tag?.id ?? null, name, tone });
      if (!tag) setName('');
      onDone?.();
    });
  };
  return (
    <form className="narrow-form" onSubmit={save} onKeyDown={onDone && onEscape(onDone)} noValidate>
      <Field
        label={tag ? 'Name of the tag' : 'New tag'}
        type="text"
        maxLength={40}
        autoFocus={!!tag}
        value={name}
        onChange={setName}
      />
      <div className="field">
        <label htmlFor={toneId}>Tone</label>
        <select id={toneId} value={tone} onChange={(event) => setTone(event.target.value as Tone)}>
          {Object.entries(TONE_WORDS).map(([value, words]) => (
            <option key={value} value={value}>
              {words}
            </option>
          ))}
        </select>
      </div>
      <ErrorText text={error} />
      <div className="actions">
        {onDone && (
          <button type="button" onClick={onDone}>
            Cancel
          </button>
        )}
        <button type="submit">{tag ? 'Save tag' : 'Add tag'}</button>
      </div>
    </form>
  );
}
