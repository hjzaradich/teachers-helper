import { useId, useRef, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { useSettings } from '../../hooks/useSettings';
import './style.css';

const DEFAULT_TIME = '07:30';

// How long after her last change a typed time is saved, if she stays in the field.
const SAVE_AFTER_MS = 1000;

/** The Reminders section of Settings. */
export function ReminderPanel() {
  const { settings, error: loadError, update } = useSettings();
  const { error, run } = useAction();
  // What she is typing. Null shows what is stored.
  const [typed, setTyped] = useState<string | null>(null);
  // Only null is stored while off, so the time she had is remembered here until she leaves.
  const [lastTime, setLastTime] = useState(DEFAULT_TIME);
  const headingId = useId();
  const errorId = useId();

  // What she chose last, shown while it is still being saved.
  const [choice, setChoice] = useState<{ time: string | null }>();
  const queue = useRef(Promise.resolve());
  const newest = useRef(0);
  const [saved, setSaved] = useState(false);
  const typing = useRef<number>(undefined);

  const current = choice ? choice.time : (settings?.reminderTime ?? null);

  // One save after another, because `run` drops what comes while it is busy, and her last choice must win.
  const choose = (time: string | null) => {
    const mine = ++newest.current;
    window.clearTimeout(typing.current);
    setSaved(false);
    setChoice({ time });
    setTyped(null);
    queue.current = queue.current.then(() =>
      run(async () => {
        try {
          await update({ reminderTime: time });
          if (mine === newest.current) setSaved(true);
        } finally {
          if (mine === newest.current) setChoice(undefined);
        }
      }),
    );
  };

  const type = (time: string) => {
    window.clearTimeout(typing.current);
    setSaved(false);
    setTyped(time);
    // One that is only partly filled in reads as empty.
    if (time !== '') typing.current = window.setTimeout(() => choose(time), SAVE_AFTER_MS);
  };

  const save = () => {
    if (typed === null) return;
    // A time that is only partly filled in reads as empty, and is dropped.
    if (typed === '' || current === null) return setTyped(null);
    choose(typed);
  };

  const turn = (on: boolean) => {
    if (current !== null) setLastTime(current);
    choose(on ? lastTime : null);
  };

  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Reminders</h2>
      <p className="help">
        One notification a day, when a task or checklist is due and Teacher&apos;s Helper is running. While the app
        is locked, it names nothing.
      </p>
      {settings && (
        <div className="narrow-form reminder">
          <label className="check">
            <input type="checkbox" checked={current !== null} onChange={(event) => turn(event.target.checked)} />
            Remind me once a day
          </label>
          <Field
            label="Reminder time"
            type="time"
            disabled={current === null}
            value={typed ?? current ?? lastTime}
            onChange={type}
            onBlur={save}
            onKeyDown={(event) => event.key === 'Enter' && save()}
            errorId={error ? errorId : undefined}
          />
          {/* Always there, so that the word is announced when it comes. */}
          <p role="status" className="help">
            {saved && typed === null && 'Saved.'}
          </p>
          <ErrorText text={error} id={errorId} />
        </div>
      )}
      <ErrorText text={loadError} />
    </section>
  );
}
