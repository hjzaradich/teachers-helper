import { useId, useRef, useState } from 'react';
import { ErrorText } from '../../components/ErrorText';
import { Field } from '../../components/Field';
import { useAction } from '../../hooks/useAction';
import { useSettings } from '../../hooks/useSettings';
import './style.css';

const DEFAULT_TIME = '07:30';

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

  const current = choice ? choice.time : (settings?.reminderTime ?? null);

  // One save after another, because `run` drops what comes while it is busy, and her last choice must win.
  const choose = (time: string | null) => {
    const mine = ++newest.current;
    setChoice({ time });
    setTyped(null);
    queue.current = queue.current.then(() =>
      run(async () => {
        try {
          await update({ reminderTime: time });
        } finally {
          if (mine === newest.current) setChoice(undefined);
        }
      }),
    );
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
            onChange={setTyped}
            onBlur={save}
            onKeyDown={(event) => event.key === 'Enter' && save()}
            errorId={error ? errorId : undefined}
          />
          <ErrorText text={error} id={errorId} />
        </div>
      )}
      <ErrorText text={loadError} />
    </section>
  );
}
