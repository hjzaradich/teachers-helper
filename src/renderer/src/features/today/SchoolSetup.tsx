import { useCallback, useEffect, useId, useRef, useState } from 'react';
import type { IpcInvoke } from '../../../../shared/ipc-contract';
import { invoke, messageOf, on } from '../../api';
import { ErrorText } from '../../components/ErrorText';
import { useQuery } from '../../hooks/useQuery';
import { DataSummary } from './DataSummary';
import './style.css';

type Answered = IpcInvoke['school:get'][1][number];

/** How soon after typing an answer is saved. */
const SAVE_MS = 800;

// Answers that were refused, as when too long. Kept in memory only, so that leaving the screen does not
// lose what she typed. A lock drops them: nothing typed may stay, and it could overwrite a restored answer.
const refused = new Map<Answered['key'], string>();
let locks = 0;
on('vault:state', ({ state }) => {
  if (state === 'unlocked') return;
  locks++;
  refused.clear();
});

export function SchoolSetup() {
  const { data, error } = useQuery('school:get', undefined, ['school_answer']);

  return (
    <main className="screen school-setup">
      <h1>School setup</h1>
      <p className="help">Write about the school here, not about students.</p>
      <ErrorText text={error} />
      {data && (
        <>
          <p>
            {data.filter((question) => question.answer.trim() !== '').length} of {data.length} answered
          </p>
          <ol className="questions">
            {data.map((question) => (
              <Question key={question.key} question={question} />
            ))}
          </ol>
        </>
      )}
      <DataSummary />
    </main>
  );
}

function Question({ question }: { question: Answered }) {
  const { key } = question;
  // What she has typed. Once there is any, answers from the data no longer go into the field.
  const [typed, setTyped] = useState(() => refused.get(key) ?? null);
  const [error, setError] = useState<string | null>(null);
  const unsent = useRef(typed);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const sends = useRef(0);
  // A lock closes the screen, so what this field still sends or hears after one is not to be kept.
  const [locksBefore] = useState(() => locks);
  const id = useId();
  const aboutId = `${id}-about`;
  const errorId = `${id}-error`;

  // Saves arrive in the order they are sent, so an older one cannot land after a newer one.
  const save = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    const answer = unsent.current;
    if (answer === null || locks !== locksBefore) return;
    unsent.current = null;
    const turn = ++sends.current;
    invoke('school:setAnswer', { key, answer }).then(
      () => {
        if (turn !== sends.current) return;
        refused.delete(key);
        setError(null);
      },
      (thrown) => {
        if (turn !== sends.current || locks !== locksBefore) return;
        unsent.current ??= answer; // tried again when she leaves the field
        refused.set(key, unsent.current);
        setError(messageOf(thrown));
      },
    );
  }, [key, locksBefore]);

  // A refused answer is tried again when the screen comes back, and an unsaved one is sent as it goes.
  useEffect(() => {
    save();
    return save;
  }, [save]);

  const change = (value: string) => {
    setTyped(value);
    unsent.current = value;
    if (refused.has(key)) refused.set(key, value);
    // Not put off by the next letter, so that never more than this much typing is unsaved.
    timer.current ??= setTimeout(save, SAVE_MS);
  };

  return (
    <li>
      <h2>
        <label htmlFor={id}>{question.question}</label>
      </h2>
      <dl id={aboutId}>
        <dt>Why it matters</dt>
        <dd>{question.why}</dd>
        <dt>What it switches on</dt>
        <dd>{question.switchesOn}</dd>
      </dl>
      <textarea
        id={id}
        rows={3}
        value={typed ?? question.answer}
        aria-invalid={error !== null}
        aria-describedby={error ? `${errorId} ${aboutId}` : aboutId}
        onChange={(event) => change(event.target.value)}
        onBlur={save}
      />
      <ErrorText text={error} id={errorId} />
    </li>
  );
}
