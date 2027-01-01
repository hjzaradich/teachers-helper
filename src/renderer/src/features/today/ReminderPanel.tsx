import { useId, useState } from 'react';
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

  const stored = settings?.reminderTime ?? null;
  const save = () => {
    if (typed === null) return;
    // A time that is only partly filled in reads as empty, and is dropped.
    if (typed === '' || stored === null) return setTyped(null);
    void run(async () => {
      try {
        await update({ reminderTime: typed });
      } finally {
        setTyped((since) => (since === typed ? null : since));
      }
    });
  };

  const turn = (on: boolean) => {
    if (stored !== null) setLastTime(stored);
    setTyped(null);
    void run(() => update({ reminderTime: on ? lastTime : null }));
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
            <input type="checkbox" checked={stored !== null} onChange={(event) => turn(event.target.checked)} />
            Remind me once a day
          </label>
          <Field
            label="Reminder time"
            type="time"
            disabled={stored === null}
            value={typed ?? stored ?? lastTime}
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
