import { useId, useState, type FormEvent } from 'react';
import { isLongEnough } from '../../../shared/passcode';
import { invoke } from '../api';
import { useAction } from '../hooks/useAction';
import { useSettings } from '../hooks/useSettings';
import { mismatchHelp } from '../new-passcode';
import { onEscape } from '../on-escape';
import { clearBanner } from './Banners';
import { ErrorText } from './ErrorText';
import { Field } from './Field';
import { RecoveryCodeForm } from './RecoveryCodeForm';

const WRONG_PASSCODE = 'That passcode is not right.';
const PASSCODE_CHANGED = 'Your passcode has changed, so this code was not saved. Cancel and start again.';
const TOO_SHORT = 'At least 6 characters.';

export function SecurityPanel() {
  const headingId = useId();
  return (
    <section className="panel" aria-labelledby={headingId}>
      <h2 id={headingId}>Security</h2>
      <IdleMinutes />
      <ChangePasscode />
      <NewRecoveryCode />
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
        Earlier backups still open with the passcode or recovery code they were made with.
        If someone else may know your old passcode or code, press Back up now and wait until the new backup is
        listed. Then delete the earlier backups in Finder. You cannot go back to those days after that.
      </p>
    </form>
  );
}

/** `cameBack` is false until she has been through the steps once. */
type NewCodeStep =
  | { name: 'closed'; cameBack: boolean; saved: boolean }
  | { name: 'passcode' }
  | { name: 'code'; passcode: string; recoveryCode: string };

/** Nothing is saved until Finish, so cancelling, leaving the screen or a lock keeps the old code. */
function NewRecoveryCode() {
  const [step, setStep] = useState<NewCodeStep>({ name: 'closed', cameBack: false, saved: false });
  const close = (saved: boolean) => setStep({ name: 'closed', cameBack: true, saved });

  return (
    <div className="new-recovery-code">
      {step.name === 'closed' && (
        // Takes the focus back, which would be lost with the form that had it.
        <button type="button" autoFocus={step.cameBack} onClick={() => setStep({ name: 'passcode' })}>
          Make a new recovery code
        </button>
      )}
      {step.name === 'passcode' && (
        <AskPasscode
          onRight={async (passcode) => {
            const { recoveryCode } = await invoke('vault:newRecoveryCode', undefined);
            // She can have cancelled while the passcode was checked.
            setStep((now) => (now.name === 'passcode' ? { name: 'code', passcode, recoveryCode } : now));
          }}
          onCancel={() => close(false)}
        />
      )}
      {step.name === 'code' && (
        <RecoveryCodeForm
          title="Your new recovery code"
          level="h3"
          recoveryCode={step.recoveryCode}
          doneLabel="Finish"
          onDone={async () => {
            const { passcode, recoveryCode } = step;
            // It was right a moment ago, but the form above can change it in the meantime.
            if (!(await invoke('vault:changeRecoveryCode', { passcode, recoveryCode })).ok) return PASSCODE_CHANGED;
            clearBanner('recovery');
            close(true);
          }}
          onCancel={() => close(false)}
        >
          <p>
            Keep your old code until you see "New recovery code saved." After that it no longer works here, but backups
            you already have still need it, or the passcode you had then.
          </p>
        </RecoveryCodeForm>
      )}
      <div role="status">
        {step.name === 'closed' && step.saved && <p className="changed">New recovery code saved.</p>}
      </div>
    </div>
  );
}

function AskPasscode({ onRight, onCancel }: { onRight(passcode: string): Promise<void>; onCancel(): void }) {
  const [passcode, setPasscode] = useState('');
  const { error, run } = useAction();
  const errorId = useId();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      if (!(await invoke('vault:checkPasscode', { passcode })).ok) return WRONG_PASSCODE;
      await onRight(passcode);
    });
  };

  return (
    <form className="narrow-form" onSubmit={submit} onKeyDown={onEscape(onCancel)}>
      <Field
        label="Your passcode"
        value={passcode}
        onChange={setPasscode}
        errorId={error === WRONG_PASSCODE ? errorId : undefined}
        autoFocus
      />
      <ErrorText text={error} id={errorId} />
      <div className="actions">
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="primary">Continue</button>
      </div>
    </form>
  );
}
