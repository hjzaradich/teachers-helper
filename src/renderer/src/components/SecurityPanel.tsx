import { useId, useState, type FormEvent } from 'react';
import { isLongEnough } from '../../../shared/passcode';
import { invoke } from '../api';
import { useAction } from '../hooks/useAction';
import { useSettings } from '../hooks/useSettings';
import { mismatchHelp } from '../new-passcode';
import { ErrorText } from './ErrorText';
import { Field } from './Field';

const WRONG_PASSCODE = 'That passcode is not right.';
const TOO_SHORT = 'At least 6 characters.';

export function SecurityPanel() {
  const headingId = useId();
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Security</h2>
      <IdleMinutes />
      <ChangePasscode />
    </section>
  );
}

/** Saved on Enter and on leaving the field. The main process keeps it within its limits. */
function IdleMinutes() {
  const { settings, error: loadError, update } = useSettings();
  const { error, run } = useAction();
  // What she is typing. Null shows what is stored.
  const [typed, setTyped] = useState<string | null>(null);
  const errorId = useId();

  const save = () => {
    if (typed === null) return;
    const minutes = Number(typed);
    if (typed.trim() === '' || !Number.isFinite(minutes)) return setTyped(null);
    void run(async () => {
      try {
        await update({ autoLockMinutes: minutes });
      } finally {
        setTyped((since) => (since === typed ? null : since));
      }
    });
  };

  if (!settings) return <ErrorText text={loadError} />;
  return (
    <div className="narrow-form">
      <Field
        label="Lock after idle minutes"
        type="number"
        min={5}
        max={60}
        value={typed ?? String(settings.autoLockMinutes)}
        onChange={setTyped}
        onBlur={save}
        onKeyDown={(event) => event.key === 'Enter' && save()}
        errorId={error ? errorId : undefined}
      />
      <ErrorText text={error} id={errorId} />
    </div>
  );
}

const EMPTY = { current: '', next: '', again: '' };

function ChangePasscode() {
  const [typed, setTyped] = useState(EMPTY);
  const [changed, setChanged] = useState(false);
  const [changing, setChanging] = useState(false);
  const { error, run } = useAction();
  const errorId = useId();
  const { current, next, again } = typed;

  const type = (field: keyof typeof EMPTY) => (value: string) => {
    setChanged(false);
    setTyped((before) => ({ ...before, [field]: value }));
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setChanged(false);
      if (!isLongEnough(next)) return TOO_SHORT;
      setChanging(true);
      try {
        if (!(await invoke('vault:changePasscode', { current, next })).ok) return WRONG_PASSCODE;
        setTyped(EMPTY);
        setChanged(true);
      } finally {
        setChanging(false);
      }
    });
  };

  return (
    <form className="narrow-form" onSubmit={submit}>
      <Field
        label="Current passcode"
        value={current}
        onChange={type('current')}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
      />
      <Field
        label="New passcode"
        value={next}
        onChange={type('next')}
        errorId={error === TOO_SHORT ? errorId : undefined}
      />
      <Field label="Type it again" value={again} onChange={type('again')} help={mismatchHelp(next, again)} />
      <ErrorText text={error} id={errorId} />
      <button disabled={changing || again !== next}>Change passcode</button>
      {/* The empty element stays, so that a screen reader announces what is put in it. */}
      <div role="status">{changed && <p className="changed">Passcode changed.</p>}</div>
      <p className="help">
        Earlier backups still open with the passcode they were made with, or with your recovery code.
      </p>
    </form>
  );
}
